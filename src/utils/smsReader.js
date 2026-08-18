import { PermissionsAndroid, Platform } from 'react-native';
import SmsAndroid from 'react-native-get-sms-android';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSMS, addPendingSMSExpense, getPendingSMSExpenses } from './smsParser';
import { getMerchantCategory } from './storage';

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

  let added = 0;
  for (const msg of messages) {
    const id = String(msg._id);
    if (scannedIds.has(id)) continue;
    scannedIds.add(id);

    const parsed = parseSMS(msg.body, msg.address, Number(msg.date) || null);
    if (parsed && !alreadyPendingRaw.has(parsed.rawSMS)) {
      // If the user has previously categorized this merchant/person,
      // apply that instead of the generic keyword guess or Pending. VPA is
      // checked first when present — more stable than the name text, which
      // different SMS templates format differently for the same payee.
      const learnedCategory = await getMerchantCategory(parsed.merchant, parsed.vpa);
      if (learnedCategory) parsed.category = learnedCategory;
      await addPendingSMSExpense(parsed);
      alreadyPendingRaw.add(parsed.rawSMS);
      added++;
    }
  }

  await saveScannedIds(scannedIds);
  return { ok: true, added, scanned: messages.length };
}
