import { PermissionsAndroid, Platform } from 'react-native';
import SmsAndroid from 'react-native-get-sms-android';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSMS, addPendingSMSExpense, getPendingSMSExpenses, updatePendingSMSExpense, guessCategory } from './smsParser';
import { getMerchantCategory, getSettings, getExpenses, saveExpense } from './storage';
import { logError } from './logger';
import { parseSmsWithAI } from './aiSmsParser';

const SCANNED_IDS_KEY = '@sms_scanned_ids';
const MAX_TRACKED_IDS = 500;

export async function requestSmsPermission() {
  if (Platform.OS !== 'android') return false;
  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.READ_SMS,
    {
      title: 'Read SMS for Expense Detection',
      message: 'Expense Tracker reads bank SMS (e.g. HDFC Bank) to auto-detect spends. Nothing leaves your device.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    }
  );
  return granted === PermissionsAndroid.RESULTS.GRANTED;
}

async function getScannedIds() {
  try {
    const raw = await AsyncStorage.getItem(SCANNED_IDS_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

async function saveScannedIds(idSet) {
  const arr = Array.from(idSet).slice(-MAX_TRACKED_IDS);
  await AsyncStorage.setItem(SCANNED_IDS_KEY, JSON.stringify(arr));
}

function listInboxSms(filter) {
  return new Promise((resolve, reject) => {
    SmsAndroid.list(
      JSON.stringify(filter),
      (fail) => reject(new Error(fail)),
      (count, smsListJson) => resolve(JSON.parse(smsListJson))
    );
  });
}

// Scans the device SMS inbox, parses bank messages, and queues newly found
// spends into the pending SMS expense list (reviewed in SMSReviewScreen).
// Already-scanned message ids are tracked so re-running this only picks up
// new SMS, and rejecting a pending item in review won't bring it back.
export async function scanSmsForExpenses() {
  const hasPermission = await requestSmsPermission();
  if (!hasPermission) return { ok: false, reason: 'permission_denied' };

  const messages = await listInboxSms({ box: 'inbox', maxCount: 300 });
  const scannedIds = await getScannedIds();
  const pending = await getPendingSMSExpenses();
  const alreadyPendingRaw = new Set(pending.map((p) => p.rawSMS));

  // AI parsing (direct calls to Gemini/OpenRouter using the user's own API
  // keys) is opt-in and online-only. When it's off, or neither key has been
  // set, behavior must be byte-for-byte identical to the plain regex path —
  // this feature is strictly additive and must never be a regression risk
  // to that path.
  const settings = await getSettings();
  const aiEnabled = !!(settings.useAiSmsParsing && (settings.geminiApiKey || settings.openrouterApiKey));

  let added = 0;
  for (const msg of messages) {
    const id = String(msg._id);
    if (scannedIds.has(id)) continue;

    // A single malformed/unexpected message must never abort the whole
    // scan — without this, one bad row (near the top of the inbox, so hit
    // on every run) would silently stop every message behind it from ever
    // being scanned, indistinguishable from SMS detection "just stopping".
    try {
      const timestamp = Number(msg.date) || null;
      // AI parse is tried first when enabled, but a null result (no
      // network, timeout, bad response, or the AI decided it's not a
      // genuine transaction) always falls through to the same offline
      // regex parser used when the feature is off — that parser is the
      // permanent safety net, online or not.
      let parsed = null;
      if (aiEnabled) {
        parsed = await parseSmsWithAI(msg.body, msg.address, timestamp, settings.geminiApiKey, settings.openrouterApiKey);
      }
      if (!parsed) {
        parsed = parseSMS(msg.body, msg.address, timestamp);
      }
      // Only mark an id permanently "scanned" once it's actually recognized
      // as a transaction — a message neither parser recognizes (regex/AI
      // format gap) is left retryable on every future scan instead of
      // burned into scannedIds on the first miss. Previously ANY message
      // got marked scanned on first sight regardless of outcome, so a
      // genuine spend the parser didn't yet understand (e.g. a non-bank
      // wallet/PPI sender format) was silently invisible forever, even
      // after an app update taught the parser that format.
      if (parsed) {
        scannedIds.add(id);
        if (!alreadyPendingRaw.has(parsed.rawSMS)) {
          // Category auto-guessing (the offline keyword match inside
          // parseSMS/parseAmazonPaySms etc.) is only trusted when AI parsing
          // is turned on — with it off, every new SMS lands as "Pending"
          // instead of a keyword guess, unless a learned merchant mapping
          // below overrides it. This is a deliberate product choice: the
          // keyword guess is opt-in behavior tied to the AI toggle, not a
          // baseline feature.
          if (!aiEnabled) parsed.category = 'pending';
          // If the user has previously categorized this merchant/person,
          // apply that instead of the generic keyword guess or Pending. VPA is
          // checked first when present — more stable than the name text, which
          // different SMS templates format differently for the same payee.
          // This always applies, AI on or off — it's a rule the user taught
          // explicitly, not a guess.
          const learnedCategory = await getMerchantCategory(parsed.merchant, parsed.vpa);
          if (learnedCategory) parsed.category = learnedCategory;
          await addPendingSMSExpense(parsed);
          alreadyPendingRaw.add(parsed.rawSMS);
          added++;
        }
      }
    } catch (err) {
      scannedIds.add(id); // don't re-throw on the same bad row every scan
      logError('sms_scan', `Skipped one SMS after a parse error: ${err?.message || err}`, { sender: msg.address });
    }
  }

  await saveScannedIds(scannedIds);
  return { ok: true, added, scanned: messages.length };
}

// ─── Retroactive Reclassification ──────────────────────────────────────────
// Category guessing (keyword or AI) is opt-in behavior tied to the "Use AI
// to Detect Expenses from Messages" toggle — with it off, this is a no-op,
// so existing "Pending" items are left alone rather than retroactively
// keyword-guessed. With it on, every still-"Pending" item in the review
// queue is re-run through the same AI-then-keyword-fallback path scanning
// uses, so turning AI on retroactively fixes the backlog, not just new SMS
// going forward. Already-accepted expenses (in the main list, not the
// pending queue) only ever get the keyword fallback, never AI — accepting
// a pending item doesn't carry its rawSMS/sender over (see handleAccept in
// SMSReviewScreen.js), and the AI prompt needs the original SMS text to
// work from, not just a bare merchant name.
export async function reclassifyPendingSMS() {
  const settings = await getSettings();
  if (!settings.useAiSmsParsing) return { queueUpdated: 0, expensesUpdated: 0 };
  const aiReady = !!(settings.geminiApiKey || settings.openrouterApiKey);

  async function guessCategoryFor(rawSMS, sender, merchant) {
    if (aiReady && rawSMS) {
      try {
        const aiResult = await parseSmsWithAI(rawSMS, sender, null, settings.geminiApiKey, settings.openrouterApiKey);
        if (aiResult?.category && aiResult.category !== 'pending') return aiResult.category;
      } catch {
        // fall through to the offline keyword guess below
      }
    }
    return guessCategory(`${rawSMS || ''} ${merchant || ''}`);
  }

  let queueUpdated = 0;
  try {
    const queue = await getPendingSMSExpenses();
    for (const item of queue) {
      if (item.category !== 'pending') continue;
      const newCategory = await guessCategoryFor(item.rawSMS, item.sender, item.merchant);
      if (newCategory === 'pending') continue;
      await updatePendingSMSExpense(item.pendingId, { category: newCategory });
      queueUpdated++;
    }
  } catch {
    // leave queue as-is on failure
  }

  let expensesUpdated = 0;
  try {
    const expenses = await getExpenses();
    const toFix = expenses.filter((e) => e.source === 'sms' && e.category === 'pending');
    for (const e of toFix) {
      const newCategory = guessCategory(e.merchant || '');
      if (newCategory !== 'pending') {
        await saveExpense({ ...e, category: newCategory });
        expensesUpdated++;
      }
    }
  } catch {
    // leave already-saved expenses as-is on failure
  }

  return { queueUpdated, expensesUpdated };
}
