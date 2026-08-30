// LLM-based bank SMS parsing — opt-in, online-only. The app calls Gemini and
// OpenRouter DIRECTLY from the phone using API keys the user pastes into
// Settings (stored only in AsyncStorage, on-device — never committed to git,
// and never sent anywhere except straight to Google's or OpenRouter's own
// APIs when parsing a message). There is no middleman server: an earlier
// version of this feature proxied through a self-hosted n8n webhook, but
// that required a 24/7 host, so it was removed. Gemini is tried first (it's
// the more capable free-tier model); OpenRouter is a fallback for whichever
// key(s) the user has set.
//
// This is strictly additive to src/utils/smsParser.js's parseSMS(), which
// remains the always-available offline fallback. Any failure here — no key
// configured, no network, timeout, bad response, invalid JSON, non-
// transaction — resolves to null so the caller (scanSmsForExpenses in
// smsReader.js) can fall through to the regex parser exactly as it always
// has.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CATEGORIES } from '../theme';
import { resolveBankName, extractVpa } from './smsParser';

const REQUEST_TIMEOUT_MS = 10000;
const CUSTOM_CATEGORIES_KEY = '@custom_categories'; // same key CategoriesContext.js reads

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';
// OpenRouter's free-model catalog rotates over time — if this id gets
// retired/renamed, pick a current ":free"-tagged chat model from
// https://openrouter.ai/models and swap it in here.
const OPENROUTER_MODEL = 'meta-llama/llama-3.1-8b-instruct:free';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

async function getValidCategoryIds() {
  const ids = new Set(CATEGORIES.map((c) => c.id));
  try {
    const raw = await AsyncStorage.getItem(CUSTOM_CATEGORIES_KEY);
    if (raw) {
      const custom = JSON.parse(raw);
      if (Array.isArray(custom)) custom.forEach((c) => c?.id && ids.add(c.id));
    }
  } catch {
    // fine to validate against just the built-in list if custom categories can't be read
  }
  return ids;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Local (not UTC) "HH:mm" for a given epoch ms — same fallback semantics as
// smsParser.js's msToTimeStr, used when the AI response omits a time.
function msToTimeStr(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function msToDateStr(ms) {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Builds the prompt sent to whichever LLM is being used. Mirrors the schema
// and exclusion-phrase guidance the offline regex parser already applies
// (see NON_GENUINE_RE in smsParser.js) so the AI path and the regex fallback
// classify "genuine transaction" the same way.
function buildPrompt(rawSMS, sender, categoryIds) {
  return `You are a strict parser for Indian bank/UPI SMS messages. You will be given the raw text of one SMS and must decide whether it describes a GENUINE, ALREADY-COMPLETED debit/spend transaction, then extract structured fields.

SMS sender: ${sender || 'unknown'}
SMS text:
"""
${rawSMS}
"""

Respond with ONLY a single JSON object (no markdown, no code fences, no commentary) matching exactly this shape:
{
  "isTransaction": boolean,
  "amount": number,
  "merchant": string,
  "date": string,
  "time": string,
  "paymentMethod": string,
  "category": string
}

Field rules:
- "isTransaction": true only if this SMS reports a completed, already-happened debit/spend of the account holder's own money (e.g. "debited", "spent", "paid", "sent"). Set it to false for anything else, including: OTPs or "do not share" codes; "will be debited"/"will be charged"/future-tense notices; declined/failed/reversed/refunded/cancelled transactions; insufficient balance notices; cashback, reward points, offers, discounts, coupons, "flat X% off"; pre-approved/instant loan offers; "apply now"/"avail now"/"click here"/download/subscribe/unsubscribe marketing; lucky draw/"congratulations"/"win" promos; KYC or "verify your account"/"block your card"/"link your account" phishing-style alerts; EMI-starting or "as low as" ads; minimum-due/bill-due/due-date/auto-debit reminders or standing instructions; ECS returns; investment/mutual fund/SIP/policy/insurance pitches; "overlimit"/"restore limit"/"negative impact"/"ignore if paid"/"ignore if already paid" payment-due nudges; balance-check or transaction-confirmation-request messages. If in doubt, prefer false.
- "amount": the transaction amount as a plain number (no currency symbol, no commas). 0 if isTransaction is false or no amount is present.
- "merchant": the payee/merchant/beneficiary name as written in the SMS, trimmed of trailing reference numbers or boilerplate. Empty string if unknown.
- "date": the transaction date in "YYYY-MM-DD" format if the SMS states one; otherwise empty string (the app will fall back to the SMS's own received timestamp).
- "time": the transaction time in 24-hour "HH:mm" format if the SMS states one; otherwise empty string.
- "paymentMethod": one of "upi", "credit", "debit", "cash", "netbanking" — infer from context (UPI/VPA mention -> "upi", "credit card"/"card ending" with a credit card context -> "credit", debit card -> "debit"). Default to "upi" if unclear.
- "category": your best-guess single category id for this spend, chosen ONLY from this exact list of ids: ${categoryIds.join(', ')}. Pick "pending" if you cannot confidently categorize it. Never invent an id that isn't in this list.

Return ONLY the JSON object.`;
}

function parseModelJson(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  // Models sometimes wrap JSON in ```json ... ``` fences despite instructions
  // not to — strip fences before parsing rather than failing outright.
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

async function callGemini(prompt, apiKey) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${GEMINI_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return parseModelJson(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenRouter(prompt, apiKey) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    return parseModelJson(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Validates + normalizes a raw model JSON response into the same
// pending-expense shape addPendingSMSExpense()/makePendingExpense() in
// smsParser.js produce. Returns null if the response doesn't look like a
// genuine, usable transaction.
function normalizeResult(data, rawSMS, sender, smsTimestampMs, validCategoryIds) {
  if (!isPlainObject(data)) return null;
  if (data.isTransaction !== true) return null;

  const amount = Number(data.amount);
  const merchant = typeof data.merchant === 'string' ? data.merchant.trim() : '';
  if (!amount || isNaN(amount) || amount <= 0 || !merchant) return null;

  const category = typeof data.category === 'string' && validCategoryIds.has(data.category)
    ? data.category
    : null; // fall back to Pending rather than trust an invented category id

  const date = typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
    ? data.date
    : (smsTimestampMs ? msToDateStr(smsTimestampMs) : msToDateStr(Date.now()));

  const time = typeof data.time === 'string' && /^\d{2}:\d{2}$/.test(data.time)
    ? data.time
    : msToTimeStr(smsTimestampMs);

  const paymentMethod = typeof data.paymentMethod === 'string' && data.paymentMethod
    ? data.paymentMethod
    : 'upi';

  return {
    pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    amount,
    merchant,
    date,
    time,
    category,
    paymentMethod,
    rawSMS,
    sender: sender || 'Unknown',
    bank: resolveBankName(sender),
    vpa: extractVpa(rawSMS),
  };
}

// Tries Gemini first (if a key is set), then OpenRouter (if a key is set and
// Gemini wasn't attempted or failed). Returns null — never throws — on any
// failure or if neither key is configured, so the caller always has the
// offline regex parser as a safety net.
export async function parseSmsWithAI(rawSMS, sender, smsTimestampMs, geminiApiKey, openrouterApiKey) {
  if (!rawSMS || (!geminiApiKey && !openrouterApiKey)) return null;

  const validCategoryIds = await getValidCategoryIds();
  const prompt = buildPrompt(rawSMS, sender, Array.from(validCategoryIds));

  if (geminiApiKey) {
    const data = await callGemini(prompt, geminiApiKey);
    const result = normalizeResult(data, rawSMS, sender, smsTimestampMs, validCategoryIds);
    if (result) return result;
  }

  if (openrouterApiKey) {
    const data = await callOpenRouter(prompt, openrouterApiKey);
    const result = normalizeResult(data, rawSMS, sender, smsTimestampMs, validCategoryIds);
    if (result) return result;
  }

  return null;
}
