import AsyncStorage from '@react-native-async-storage/async-storage';
import { BANK_HEADER_CODES } from './bankHeaderCodes';
import { getExpenses, saveExpense } from './storage';
import { logInfo, logWarn } from './logger';

const PENDING_SMS_KEY = '@pending_sms_expenses';

// ─── Types ────────────────────────────────────────────────────────────────────
// PendingSMSExpense: {
//   pendingId: string,
//   amount: number,
//   merchant: string,
//   date: string (YYYY-MM-DD),
//   category: string,
//   rawSMS: string,
//   sender: string,
// }

// ─── Storage helpers ──────────────────────────────────────────────────────────
export async function getPendingSMSExpenses() {
  try {
    const raw = await AsyncStorage.getItem(PENDING_SMS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function addPendingSMSExpense(item) {
  try {
    const list = await getPendingSMSExpenses();
    list.unshift(item);
    await AsyncStorage.setItem(PENDING_SMS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export async function updatePendingSMSExpense(pendingId, updates) {
  try {
    const list = await getPendingSMSExpenses();
    const updated = list.map((item) =>
      item.pendingId === pendingId ? { ...item, ...updates } : item
    );
    await AsyncStorage.setItem(PENDING_SMS_KEY, JSON.stringify(updated));
    return true;
  } catch {
    return false;
  }
}

export async function removePendingSMSExpense(pendingId) {
  try {
    const list = await getPendingSMSExpenses();
    const filtered = list.filter((item) => item.pendingId !== pendingId);
    await AsyncStorage.setItem(PENDING_SMS_KEY, JSON.stringify(filtered));
    return true;
  } catch {
    return false;
  }
}

export async function clearAllPendingSMSExpenses() {
  try {
    await AsyncStorage.removeItem(PENDING_SMS_KEY);
    return true;
  } catch {
    return false;
  }
}

// ─── HDFC Bank specific patterns ────────────────────────────────────────────
// Verified against real HDFCBK-T/-S SMS pulled from device (senders like
// AD-HDFCBK-S, VM-HDFCBK-T, JM-HDFCBK-S/T, JD-HDFCBK-S, VD-HDFCBK-T).
const HDFC_SENDER_RE = /HDFCBK/i;

// Messages that mention money but are NOT a completed spend — must be
// excluded before the generic amount/keyword matching below ever runs.
const HDFC_NON_TXN_RE = /mandate set|verification code|registration alert|biometric login|successfully (deleted|enabled|disabled)|process initiated/i;

// "Spent Rs.5000 From HDFC Bank Card x4397 At MERCHANT On 2026-08-01:20:56:01 Bal Rs.106193.43"
// Also seen: "Spent Rs.6795 On HDFC Bank Card 6553 At ASSPL On 2026-08-02:17:30:25..." —
// same alert, but "On" instead of "From" and no "x" before the card digits.
const HDFC_CARD_SPEND_RE = /Spent\s+Rs\.?\s*([\d,]+(?:\.\d{1,2})?)\s+(?:From|On)\s+HDFC\s+Bank\s+Card\s+x?(\d+)\s+At\s+(.+?)\s+On\s+(\d{4}-\d{2}-\d{2}):(\d{2}):(\d{2}):(\d{2})/is;

// "UPI Mandate:\nSent Rs.219.00\nfrom HDFC Bank A/c 6296\nTo APPLE MEDIA SERVICES\n01/08/26"
const HDFC_UPI_MANDATE_RE = /UPI Mandate:\s*Sent\s+Rs\.?\s*([\d,]+(?:\.\d{1,2})?)\s+from\s+HDFC Bank A\/c\s*\*?(\d+)\s+To\s+(.+?)\s*\n\s*(\d{2}\/\d{2}\/\d{2})/is;

// "Sent Rs.100.00\nFrom HDFC Bank A/C *6296\nTo HOTEL SGS\nOn 02/08/26" (regular UPI debit)
const HDFC_UPI_SENT_RE = /^Sent\s+Rs\.?\s*([\d,]+(?:\.\d{1,2})?)\s*\n\s*From\s+HDFC Bank A\/C\s*\*?(\d+)\s*\n\s*To\s+(.+?)\s*\n\s*On\s+(\d{2}\/\d{2}\/\d{2})/is;

// "DEAR HDFCBANK CARDMEMBER, PAYMENT OF Rs. 7720.00 RECEIVED TOWARDS YOUR
// CREDIT CARD ENDING WITH 6553 ON 2-8-2026.YOUR AVAILABLE LIMIT IS RS. ..."
// This is HDFC confirming a bill payment landed on the card, not a debit
// from this account -- it's only imported because in practice it's often
// the *only* record of that spend (e.g. paid via a channel/account this
// phone has no other SMS for). Where the actual debit is also captured
// separately (as with a UPI "Sent" to a bill-payment biller), the
// existing debit/credit keyword gate on the generic bank path already
// filters out the equivalent same-bank confirmation SMS to avoid a
// double count -- this HDFC-specific format needs its own recognizer
// since it doesn't go through that generic path.
const HDFC_CARD_PAYMENT_RECEIVED_RE = /PAYMENT\s+OF\s+Rs\.?\s*([\d,]+(?:\.\d{1,2})?)\s+RECEIVED\s+TOWARDS\s+YOUR\s+CREDIT\s+CARD\s+ENDING\s+WITH\s+(\d+)\s+ON\s+(\d{1,2})-(\d{1,2})-(\d{4})/i;

function parseHDFCDate(ddmmyy) {
  const [dd, mm, yy] = ddmmyy.split('/');
  const yyyy = Number(yy) < 70 ? `20${yy}` : `19${yy}`;
  return `${yyyy}-${mm}-${dd}`;
}

function parseHDFCDMYDate(dd, mm, yyyy) {
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

// Local (not UTC) "HH:mm" for a given epoch ms — used as a best-effort
// fallback when the SMS body itself doesn't carry a time (most formats
// only carry a date), so the SMS's actual received time is used instead
// of the moment the user happens to scan for it later.
function msToTimeStr(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function parseHDFCSms(rawSMS, sender, smsTimestampMs) {
  if (HDFC_NON_TXN_RE.test(rawSMS)) return null;

  let m = rawSMS.match(HDFC_CARD_SPEND_RE);
  if (m) {
    const merchant = m[3].trim();
    return {
      pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: parseFloat(m[1].replace(/,/g, '')),
      merchant,
      date: m[4],
      time: `${m[5]}:${m[6]}`, // exact time embedded in the SMS itself
      category: guessCategory(rawSMS + ' ' + merchant),
      paymentMethod: 'credit',
      rawSMS,
      sender: sender || 'HDFC Bank',
      bank: 'HDFC Bank',
    };
  }

  m = rawSMS.match(HDFC_UPI_MANDATE_RE);
  if (m) {
    const merchant = m[3].trim();
    return {
      pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: parseFloat(m[1].replace(/,/g, '')),
      merchant,
      date: parseHDFCDate(m[4]),
      time: msToTimeStr(smsTimestampMs),
      category: guessCategory(rawSMS + ' ' + merchant),
      paymentMethod: 'upi',
      rawSMS,
      sender: sender || 'HDFC Bank',
      bank: 'HDFC Bank',
    };
  }

  m = rawSMS.match(HDFC_UPI_SENT_RE);
  if (m) {
    const merchant = m[3].trim();
    return {
      pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: parseFloat(m[1].replace(/,/g, '')),
      merchant,
      date: parseHDFCDate(m[4]),
      time: msToTimeStr(smsTimestampMs),
      category: guessCategory(rawSMS + ' ' + merchant),
      paymentMethod: 'upi',
      rawSMS,
      sender: sender || 'HDFC Bank',
      bank: 'HDFC Bank',
    };
  }

  m = rawSMS.match(HDFC_CARD_PAYMENT_RECEIVED_RE);
  if (m) {
    const last4 = m[2];
    return {
      pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: parseFloat(m[1].replace(/,/g, '')),
      merchant: `Credit Card Payment (••${last4})`,
      date: parseHDFCDMYDate(m[3], m[4], m[5]),
      time: msToTimeStr(smsTimestampMs),
      category: 'card_payment',
      paymentMethod: 'upi',
      rawSMS,
      sender: sender || 'HDFC Bank',
      bank: 'HDFC Bank',
    };
  }

  logWarn('sms_parse', 'HDFC sender matched but no known HDFC format hit — falling back to generic parser', rawSMS);
  return null;
}

// ─── SBI / ICICI / Axis / Kotak / PNB / Union Bank / IndusInd specific patterns ─
// Unlike the HDFC patterns above (verified against real device SMS), these
// are built from the commonly-documented/typical formats these banks send —
// NOT verified against an actual message from these banks. Wording can drift
// bank to bank and over time, so each parser below returns null on no match
// rather than throwing, and parseSMS() falls through to the generic
// best-effort path when that happens — this only ever adds precision on top
// of the existing generic coverage, never removes it. If a real transaction
// from one of these banks doesn't come through correctly, paste the exact
// SMS text (redact the account number) so the regex can be corrected.

const SBI_SENDER_RE = /SBI/i;
const ICICI_SENDER_RE = /ICICI/i;
const AXIS_SENDER_RE = /AXIS/i;
const KOTAK_SENDER_RE = /KOTAK/i;
const PNB_SENDER_RE = /PNB/i;
const UNIONBANK_SENDER_RE = /UNION\s*B|UNIONB|UBOI/i;
const INDUSIND_SENDER_RE = /INDUS/i;

// Amazon Pay ("Apay") wallet-balance debits — a real, completed spend, but
// the QCAMZN sender header isn't in BANK_HEADER_CODES (Amazon Pay is a PPI
// wallet, not a bank), so these never reach looksLikeBankSender()'s gate and
// were silently dropped by every path in parseSMS(). Handled as its own
// narrow, high-confidence pattern rather than loosening the bank-sender gate
// broadly, which would risk matching unrelated wallet/telecom promo SMS.
// "Payment of Rs 49.00 using Apay balance is successful at A.in. Updated
// balance is Rs 37.00. If not u? Pls call ... - SMS via Pine Labs"
const AMAZON_PAY_SENDER_RE = /QCAMZN/i;
const AMAZON_PAY_SPEND_RE = /Payment of Rs\.?\s*([\d,]+(?:\.\d{1,2})?)\s+using Apay balance is successful at\s+([^.]+)\./i;

function parseAmazonPaySms(rawSMS, sender, smsTimestampMs) {
  const m = rawSMS.match(AMAZON_PAY_SPEND_RE);
  if (!m) return null;
  const amount = parseFloat(m[1].replace(/,/g, ''));
  if (!amount) return null;
  const merchant = m[2].trim();
  return {
    pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    amount,
    merchant,
    date: smsTimestampMs ? msToDateStr(smsTimestampMs) : getTodayString(),
    time: smsTimestampMs ? msToTimeStr(smsTimestampMs) : null,
    category: guessCategory(rawSMS + ' ' + merchant),
    paymentMethod: 'upi',
    rawSMS,
    sender: sender || 'Unknown',
    bank: 'Amazon Pay',
  };
}

const MONTH_MAP = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Handles the date shapes seen across these banks' templates:
// "07-08-26" / "07/08/2026" (DD-MM-YY(YY)) and "07-Aug-26" / "07Aug26" (DD-Mon-YY, SBI often omits separators).
function parseFlexibleBankDate(str) {
  if (!str) return null;
  let m = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})$/);
  if (m) {
    const [, dd, mm, yy] = m;
    const yyyy = yy.length === 2 ? (Number(yy) < 70 ? `20${yy}` : `19${yy}`) : yy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  m = str.match(/^(\d{1,2})[-\/]?([A-Za-z]{3})[-\/]?(\d{2,4})$/);
  if (m) {
    const [, dd, mon, yy] = m;
    const mm = MONTH_MAP[mon.toLowerCase()];
    if (!mm) return null;
    const yyyy = yy.length === 2 ? (Number(yy) < 70 ? `20${yy}` : `19${yy}`) : yy;
    return `${yyyy}-${String(mm).padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return null;
}

function makePendingExpense({ amount, merchant, dateStr, smsTimestampMs, rawSMS, sender, bank, paymentMethod }) {
  const date = parseFlexibleBankDate(dateStr) || (smsTimestampMs ? msToDateStr(smsTimestampMs) : getTodayString());
  const category = guessCategory(rawSMS + ' ' + merchant);
  logInfo('sms_parse', `${bank}: parsed ${paymentMethod} ₹${amount} → ${merchant}`, { category, date });
  return {
    pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    amount,
    merchant,
    date,
    time: msToTimeStr(smsTimestampMs),
    category,
    paymentMethod,
    rawSMS,
    sender: sender || bank,
    bank,
  };
}

// "Dear UPI user A/C X1234 debited by 500.0 on date 07Aug26 trf to MERCHANT
// Refno 123456789012. If not done by u, forward this sms to ... to block UPI"
const SBI_UPI_RE = /A\/C\s*[A-Za-z0-9]*\s+debited\s+by\s+([\d,]+(?:\.\d{1,2})?)\s+on\s+date\s+(\d{1,2}[A-Za-z]{3}\d{2,4})\s+trf\s+to\s+(.+?)\s+Refno/is;
// "Rs.500.00 spent on your SBI Credit Card ending 1234 at MERCHANT on 07-08-26"
const SBI_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+on\s+(?:your\s+)?SBI\s+(?:Credit\s+)?Card\s+(?:ending\s+)?(?:no\.?\s*)?[A-Za-z0-9]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;

function parseSBISms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(SBI_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[3].trim(), dateStr: m[2],
      smsTimestampMs, rawSMS, sender, bank: 'State Bank of India', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(SBI_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'State Bank of India', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'SBI sender matched but no known SBI format hit — falling back to generic parser', rawSMS);
  return null;
}

// "Dear Customer, Acct XX123 debited with INR 500.00 on 07-AUG-26 & credited
// to MERCHANT (UPI Ref no 123456789012)." — also seen with "debited for Rs".
const ICICI_UPI_RE = /Acct\s+[A-Za-z0-9]*\s+debited\s+(?:for|with)\s+(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})[^;]*?(?:credited\s+to|;)\s*(.+?)(?:\s*\(|\.|;|\s+UPI)/is;
// "ICICI Bank Card XX1234 used for Rs 500.00 at MERCHANT on 07-Aug-26"
const ICICI_CARD_RE = /ICICI\s+Bank\s+Card\s+[A-Za-z0-9]*\s+used\s+for\s+(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;

function parseICICISms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(ICICI_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[3].trim(), dateStr: m[2],
      smsTimestampMs, rawSMS, sender, bank: 'ICICI Bank', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(ICICI_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'ICICI Bank', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'ICICI sender matched but no known ICICI format hit — falling back to generic parser', rawSMS);
  return null;
}

// "INR 500.00 debited from A/c no. XX1234 on 07-08-26 towards
// UPI/P2M/123456789012/MERCHANT. Avl bal INR ..."
const AXIS_UPI_RE = /INR\s*([\d,]+(?:\.\d{1,2})?)\s+debited\s+from\s+A\/c\s+no\.?\s*[A-Za-z0-9]*\s+on\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})\s+towards\s+UPI\/[A-Za-z0-9]*\/\d+\/(.+?)(?:\.|\s+Avl)/is;
// "Rs.500.00 spent on Axis Bank Card no. XX1234 at MERCHANT on 07-08-26"
const AXIS_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+on\s+Axis\s+Bank\s+Card\s+no\.?\s*[A-Za-z0-9]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/is;

function parseAxisSms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(AXIS_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[3].trim(), dateStr: m[2],
      smsTimestampMs, rawSMS, sender, bank: 'Axis Bank', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(AXIS_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Axis Bank', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'Axis sender matched but no known Axis format hit — falling back to generic parser', rawSMS);
  return null;
}

// "Sent Rs.500.00 from Kotak Bank AC X1234 to MERCHANT on 07-08-26. UPI Ref ..."
const KOTAK_UPI_RE = /Sent\s+(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+from\s+Kotak\s+Bank\s+AC\s*[A-Za-z0-9]*\s+to\s+(.+?)\s+on\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/is;
// "Rs.500.00 spent using Kotak Debit Card X1234 at MERCHANT on 07-08-26"
const KOTAK_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+using\s+Kotak\s+(?:Debit|Credit)\s+Card\s*[A-Za-z0-9]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/is;

function parseKotakSms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(KOTAK_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Kotak Mahindra Bank', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(KOTAK_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Kotak Mahindra Bank', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'Kotak sender matched but no known Kotak format hit — falling back to generic parser', rawSMS);
  return null;
}

// "Rs 500.00 debited from A/c ..1234 and credited to MERCHANT on 07-08-26
// through UPI Ref no 123456789012" (typical PNB UPI debit template)
const PNB_UPI_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+debited\s+from\s+A\/c\s*\.*[A-Za-z0-9]*\s+and\s+credited\s+to\s+(.+?)\s+on\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/is;
// "Rs.500.00 spent on your PNB Debit Card ...1234 at MERCHANT on 07-08-26"
const PNB_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+on\s+(?:your\s+)?PNB\s+(?:Debit|Credit)\s+Card\s*[A-Za-z0-9.]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;

function parsePNBSms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(PNB_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Punjab National Bank', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(PNB_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Punjab National Bank', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'PNB sender matched but no known PNB format hit — falling back to generic parser', rawSMS);
  return null;
}

// "Rs.500.00 debited from your A/c ..1234 on 07-08-26 to MERCHANT.
// UPI Ref 123456789012" (typical Union Bank of India UPI debit template)
const UNIONBANK_UPI_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+debited\s+from\s+(?:your\s+)?A\/c\s*[A-Za-z0-9]*\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})\s+to\s+(.+?)(?:\.|\s+UPI)/is;
// "Rs.500.00 spent on your Union Bank Debit Card ...1234 at MERCHANT on 07-08-26"
const UNIONBANK_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+on\s+(?:your\s+)?Union\s+Bank\s+(?:Debit|Credit)\s+Card\s*[A-Za-z0-9.]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;

function parseUnionBankSms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(UNIONBANK_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[3].trim(), dateStr: m[2],
      smsTimestampMs, rawSMS, sender, bank: 'Union Bank of India', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(UNIONBANK_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'Union Bank of India', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'Union Bank sender matched but no known Union Bank format hit — falling back to generic parser', rawSMS);
  return null;
}

// "Rs 500.00 debited from A/c ..1234 to MERCHANT via UPI on 07-08-26"
// (typical IndusInd Bank UPI debit template)
const INDUSIND_UPI_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+debited\s+from\s+A\/c\s*[A-Za-z0-9]*\s+to\s+(.+?)\s+via\s+UPI\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;
// "Rs.500.00 spent on your IndusInd Bank Card ...1234 at MERCHANT on 07-08-26"
const INDUSIND_CARD_RE = /(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+spent\s+on\s+(?:your\s+)?IndusInd\s+Bank\s+Card\s*[A-Za-z0-9.]*\s+at\s+(.+?)\s+on\s+(\d{1,2}[-\/][A-Za-z0-9]{2,4}[-\/]\d{2,4})/is;

function parseIndusIndSms(rawSMS, sender, smsTimestampMs) {
  if (NON_GENUINE_RE.test(rawSMS)) return null;
  let m = rawSMS.match(INDUSIND_UPI_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'IndusInd Bank', paymentMethod: 'upi',
    });
  }
  m = rawSMS.match(INDUSIND_CARD_RE);
  if (m) {
    return makePendingExpense({
      amount: parseFloat(m[1].replace(/,/g, '')), merchant: m[2].trim(), dateStr: m[3],
      smsTimestampMs, rawSMS, sender, bank: 'IndusInd Bank', paymentMethod: 'credit',
    });
  }
  logWarn('sms_parse', 'IndusInd sender matched but no known IndusInd format hit — falling back to generic parser', rawSMS);
  return null;
}

// ─── Genuine bank sender / message gating (non-HDFC banks) ─────────────────
// The generic path below has no per-bank template to lean on, so it needs
// its own gate to avoid treating promo SMS, OTPs, payment reminders, or a
// personal text ("paid 500 for lunch") as a real spend.

// Real bank txn alerts come from short DLT-registered alphanumeric sender
// IDs (e.g. VM-SBIINB, AD-ICICIB, JD-AXISBK-S) — never a plain 10-digit
// mobile number, which is how personal SMS or number-spoofed spam show up.
const PHONE_NUMBER_SENDER_RE = /^\+?\d{10,13}$/;
const BANK_SENDER_FORMAT_RE = /^([A-Z]{2}-)?[A-Z0-9]{3,15}(-[A-Z])?$/i;

// Single source of truth for both "is this a real bank sender" and "which
// bank is this" — a code appearing more than once (e.g. two DLT header
// variants for the same bank) just means either one resolves to the name.
const BANK_NAME_LOOKUP = [
  ['SBI', 'State Bank of India'], ['HDFC', 'HDFC Bank'], ['ICICI', 'ICICI Bank'],
  ['AXIS', 'Axis Bank'], ['KOTAK', 'Kotak Mahindra Bank'],
  ['PNB', 'Punjab National Bank'], ['BOB', 'Bank of Baroda'], ['BARODA', 'Bank of Baroda'],
  ['CANBNK', 'Canara Bank'], ['CANARA', 'Canara Bank'],
  ['UNIONB', 'Union Bank of India'], ['UBOI', 'Union Bank of India'],
  ['IDFC', 'IDFC FIRST Bank'], ['YESBNK', 'Yes Bank'], ['YESBANK', 'Yes Bank'],
  ['INDUS', 'IndusInd Bank'], ['RBL', 'RBL Bank'],
  ['FEDBNK', 'Federal Bank'], ['FEDERAL', 'Federal Bank'],
  ['SCBANK', 'Standard Chartered'], ['SCBL', 'Standard Chartered'],
  ['CITIBK', 'Citibank'], ['CITI', 'Citibank'], ['HSBC', 'HSBC'],
  ['BOI', 'Bank of India'], ['IOBCHN', 'Indian Overseas Bank'], ['IOB', 'Indian Overseas Bank'],
  ['UCOBNK', 'UCO Bank'], ['UCO', 'UCO Bank'], ['IDBIBK', 'IDBI Bank'], ['IDBI', 'IDBI Bank'],
  ['AUBANK', 'AU Small Finance Bank'], ['AUSFB', 'AU Small Finance Bank'],
  ['BANDHN', 'Bandhan Bank'], ['DBSBNK', 'DBS Bank'], ['KVBANK', 'Karur Vysya Bank'],
  ['SIBSMS', 'South Indian Bank'], ['TMBSMS', 'Tamilnad Mercantile Bank'],
  ['JKBANK', 'J&K Bank'], ['PAYTMB', 'Paytm Payments Bank'], ['PAYTM', 'Paytm Payments Bank'],
  ['AMEXIN', 'American Express'], ['AMEX', 'American Express'],
  ['SLICEB', 'Slice'], ['SLICE', 'Slice'], ['JUPMNY', 'Jupiter'], ['JUPITER', 'Jupiter'],
  ['INDBNK', 'Indian Bank'], ['INDIAN', 'Indian Bank'], ['MAHABK', 'Bank of Maharashtra'],
  ['CENTBK', 'Central Bank of India'], ['PSBANK', 'Punjab & Sind Bank'],
  ['DCBBNK', 'DCB Bank'], ['EQUITB', 'Equitas Small Finance Bank'],
];
const KNOWN_BANK_CODES = BANK_NAME_LOOKUP.map(([code]) => code);

// Real sender IDs look like "<2-letter telco>-<6-char DLT header>(-<route
// letter>)?" (e.g. "JX-HDFCBK-S"). Pulling the header out lets us do an
// exact lookup against BANK_HEADER_CODES instead of a fuzzy substring scan.
function extractHeaderCode(sender) {
  const s = (sender || '').trim().toUpperCase();
  const m = s.match(/^(?:[A-Z]{2}-)?([A-Z0-9]{3,15})(?:-[A-Z])?$/);
  return m ? m[1] : null;
}

// BANK_HEADER_CODES is a ~1400-entry snapshot of TRAI-registered bank/NBFC
// SMS headers (see bankHeaderCodes.js) — covers far more banks than the
// small curated list above, so alerts from banks outside that shortlist
// still pass this gate instead of being silently dropped. The curated
// root-code substring check stays as a fallback for headers newer than
// that snapshot, or minor variants sharing the same brand root.
function looksLikeBankSender(sender) {
  if (!sender) return false;
  const s = sender.trim().toUpperCase();
  if (PHONE_NUMBER_SENDER_RE.test(s)) return false;
  if (!BANK_SENDER_FORMAT_RE.test(s)) return false;
  const code = extractHeaderCode(s);
  if (code && BANK_HEADER_CODES[code]) return true;
  return KNOWN_BANK_CODES.some((root) => s.includes(root));
}

// Most raw registry names are ALL CAPS legal names — title-case those for
// display, but leave already-mixed-case entries (already readable) alone.
function toDisplayCase(name) {
  if (!name || name !== name.toUpperCase()) return name;
  const smallWords = new Set(['of', 'and', 'the', 'for']);
  return name
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && smallWords.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function resolveBankName(sender) {
  const s = (sender || '').trim().toUpperCase();
  const curated = BANK_NAME_LOOKUP.find(([code]) => s.includes(code));
  if (curated) return curated[1];
  const code = extractHeaderCode(s);
  const registryName = code && BANK_HEADER_CODES[code];
  return registryName ? toDisplayCase(registryName) : 'Unknown Bank';
}

// Excludes OTPs, promos, reminders, and non-completed transactions so they
// never get treated as a genuine spend even when they mention an amount.
const NON_GENUINE_RE = new RegExp(
  [
    'otp', 'one time password', 'do not share',
    'will be debited', 'will be charged', 'shall be debited', 'going to be debited',
    'requested for', 'authorize the transaction', 'approve the transaction',
    'declined', 'transaction failed', 'reversed', 'refunded', 'refund of', 'cancelled',
    'insufficient balance', 'cashback', 'reward point', '\\boffer\\b', 'discount',
    'coupon', 'flat \\d+% off', 'pre-?approved', 'instant loan', 'loan offer',
    'apply now', 'avail now', 'click here', 'download', 'subscribe', 'unsubscribe',
    'congratulations', 'lucky draw', '\\bwin\\b', '\\bkyc\\b', 'verify your account',
    'block your card', 'link your account', 'emi starting', 'as low as',
    'minimum due', 'bill due', 'due date', 'auto-?debit reminder', 'standing instruction',
    'ecs return', '\\binvest\\b', 'mutual fund', '\\bsip of\\b', '\\bpolicy\\b',
    'insurance', 't&c apply', 'terms and conditions apply',
    // Payment-due nudges ("pay X to avoid Y", "ignore if paid") mention an
    // amount and a debit-shaped verb ("paid") but are reminders, not a
    // completed transaction — without these, extending a generic fallback
    // to a sender-verified bank (e.g. HDFC) risks re-capturing exactly this
    // class of message as a phantom spend.
    'overlimit', 'restore limit', 'negative impact', 'ignore if paid', 'ignore if already paid',
    'seeking transaction confirmation', 'confirm txn', 'transaction check alert',
  ].join('|'),
  'i'
);

// ─── SMS Parsing ──────────────────────────────────────────────────────────────
// Patterns for Indian bank SMS debit messages
const AMOUNT_PATTERNS = [
  /(?:INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /([\d,]+(?:\.\d{1,2})?)\s*(?:INR|Rs\.?|₹)/i,
  /debited\s+(?:by\s+)?(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:amount|amt)\s*(?:of\s+)?(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
];

// Terminator alternation covers common trailers across banks (SBI's "trf to
// X Refno ...", generic "at X on DATE", "towards X for ..."); without a
// matching terminator before a character outside the class (e.g. the "?" in
// SBI's "If not u? call..." footer), the whole match fails and merchant
// silently falls back to "Unknown" instead of just stopping early.
const MERCHANT_TERMINATOR = '(?:\\s+on\\b|\\s+dated\\b|\\s+for\\b|\\s+Ref\\.?\\s*no\\b|\\s+Avl\\b|\\s+If\\b|\\s+call\\b|\\.|$)';
const MERCHANT_PATTERNS = [
  new RegExp(`at\\s+([A-Z][A-Za-z0-9\\s&\\-'\\.]{2,30}?)${MERCHANT_TERMINATOR}`, 'i'),
  new RegExp(`to\\s+([A-Z][A-Za-z0-9\\s&\\-'\\.]{2,30}?)${MERCHANT_TERMINATOR}`, 'i'),
  new RegExp(`towards\\s+([A-Za-z0-9\\s&\\-'\\.]{2,30}?)${MERCHANT_TERMINATOR}`, 'i'),
];

const FOOD_KEYWORDS = [
  'swiggy', 'zomato', 'dominos', 'mcdonalds', 'restaurant', 'food', 'cafe', 'pizza', 'biryani',
  'hotel', 'bakery', 'sweets', 'mess', 'eatery', 'kitchen', 'dhaba', 'kfc', 'burger king',
  'starbucks', 'subway', 'haldiram', 'barbeque nation', 'faasos', 'box8', 'behrouz', 'ovenstory',
  'freshmenu', 'eatfit', 'chai point', 'cafe coffee day', 'ccd', 'wow momo', 'baskin robbins',
  'krispy kreme', 'costa coffee', 'chaayos', 'third wave coffee', 'social', 'brew',
  'pizza hut', 'wendys', 'taco bell', 'nandos', 'theobroma', 'la pinoz', 'mojo pizza',
  'barista', 'blue tokai', 'sagar ratna', 'saravana bhavan', 'punjabi by nature',
  'mainland china', 'natural ice cream', 'keventers', 'giani',
];
const PETROL_KEYWORDS = [
  'petrol', 'diesel', 'fuel', 'hp pump', 'indian oil', 'bharat petroleum', 'iocl', 'hpcl',
  'petroleum', 'filling station', 'fuel station', 'shell', 'nayara energy', 'essar oil', 'petrol pump',
];
const TRANSPORT_KEYWORDS = [
  'uber', 'ola', 'rapido', 'metro', 'irctc', 'redbus', 'taxi', 'auto', 'blusmart', 'yulu',
  'bounce', 'namma yatri', 'meru cab', 'indian railways', 'flight', 'indigo', 'spicejet',
  'air india', 'goair', 'go first', 'vistara', 'akasa air', 'makemytrip', 'goibibo', 'yatra',
  'cleartrip', 'fastag', 'toll', 'parking',
  'ixigo', 'confirmtkt', 'railyatri', 'zoomcar', 'shuttl', 'chalo', 'ferry',
  'ksrtc', 'msrtc', 'apsrtc', 'tsrtc',
];
// Amazon/Flipkart get their own category (below) rather than the generic
// Shopping bucket — kept out of SHOPPING_KEYWORDS so they don't compete.
const AMAZON_KEYWORDS = ['amazon', 'amzn'];
const FLIPKART_KEYWORDS = ['flipkart'];
const ELECTRONICS_KEYWORDS = [
  'croma', 'reliance digital', 'vijay sales', 'electronics', 'poorvika', 'sangeetha mobile',
  'mi store', 'imagine store', 'samsung store', 'lot mobile',
  'boat lifestyle', 'noise', 'oneplus store', 'apple store', 'girias', 'ezone', 'bajaj electronics',
];
// UPI transfers TO a credit card biller (paying off the bill) — distinct
// from HDFC_CARD_SPEND_RE, which is a direct card swipe, not a bill pay.
// 'credit ca' (not 'credit card') so it still matches bank SMS that
// truncate the payee name, e.g. "To Bharat Connect  Credit Ca".
const CARD_PAYMENT_KEYWORDS = ['credit ca', 'card bill', 'card payment', 'cc bill', 'card due', 'creditcard'];
const SHOPPING_KEYWORDS = [
  'myntra', 'ajio', 'nykaa', 'meesho', 'shop', 'store', 'mart', 'tata cliq', 'snapdeal',
  'lenskart', 'firstcry', 'decathlon', 'ikea', 'pepperfry', 'urban company', 'westside',
  'lifestyle', 'pantaloons', 'max fashion', 'zudio', 'trends', 'shoppers stop', 'central mall',
  'h&m', 'zara', 'levis', 'nike', 'adidas', 'puma', 'reebok', 'crossword', 'sephora', 'purplle',
  'bewakoof', 'the souled store', 'chumbak', 'fabindia', 'biba', 'global desi', 'v-mart', 'v2 retail',
];
const GROCERY_KEYWORDS = [
  'bigbasket', 'grofers', 'blinkit', 'zepto', 'dmart', 'reliance fresh', 'supermarket',
  'grocery', 'jiomart', 'nature basket', 'spencer', 'more supermarket', 'star bazaar',
  'easyday', 'kirana', 'instamart', 'swiggy instamart',
  'licious', 'fresh to home', 'country delight', 'milk basket', 'otipy', 'reliance smart',
];
const ENTERTAINMENT_KEYWORDS = [
  'netflix', 'hotstar', 'prime video', 'prime membership', 'spotify', 'youtube', 'cinema',
  'pvr', 'inox', 'bookmyshow', 'apple media services', 'apple music', 'apple tv', 'icloud',
  'sonyliv', 'zee5', 'jiocinema', 'gaana', 'wynk', 'audible', 'disney+', 'district app', 'paytm insider',
  'voot', 'alt balaji', 'lionsgate play', 'mx player', 'eros now', 'playstation store', 'xbox live', 'steam games',
];
const HEALTH_KEYWORDS = [
  'hospital', 'pharmacy', 'medical', 'clinic', 'apollo', 'netmeds', '1mg', 'pharma',
  'diagnostic', 'pathology', 'dental', 'dentist', 'physio', 'medplus', 'wellness forever', 'practo',
  'pharmeasy', 'cult.fit', 'cure.fit', 'healthkart', 'max hospital', 'fortis', 'manipal hospital',
  'columbia asia', 'thyrocare', 'lal pathlabs', 'metropolis healthcare',
];
const EDUCATION_KEYWORDS = [
  'school', 'college', 'university', 'tuition', 'coaching', 'byju', 'unacademy', 'vedantu',
  'exam fee', 'admission', 'institute', 'academy', 'edutech', 'udemy', 'coursera', 'physics wallah',
  'whitehat jr', 'cuemath', 'simplilearn', 'great learning', 'upgrad', 'khan academy', 'testbook', 'gradeup',
];
// Kept separate from Utilities (electricity/water/gas/broadband bills) —
// these are almost always small mobile prepaid top-ups in practice.
const MOBILE_RECHARGE_KEYWORDS = ['recharge', 'airtel', 'jio', 'bsnl', 'vi ', 'vodafone', 'prepaid', 'dth', 'idea', 'mtnl'];
const UTILITIES_KEYWORDS = [
  'electricity', 'broadband', 'water bill', 'gas bill', 'telecom', 'lpg', 'gas cylinder',
  'wifi', 'internet bill', 'act fibernet', 'hathway', 'tata sky', 'd2h', 'piped gas',
  'mahanagar gas', 'municipal', 'property tax',
  'bses', 'tata power', 'adani electricity', 'torrent power', 'indraprastha gas', 'igl',
  'airtel xstream', 'jio fiber', 'excitel', 'spectra', 'you broadband',
];

function guessCategory(text) {
  const lower = text.toLowerCase();
  if (FOOD_KEYWORDS.some((k) => lower.includes(k))) return 'food';
  if (PETROL_KEYWORDS.some((k) => lower.includes(k))) return 'petrol';
  if (TRANSPORT_KEYWORDS.some((k) => lower.includes(k))) return 'transport';
  if (GROCERY_KEYWORDS.some((k) => lower.includes(k))) return 'groceries';
  if (AMAZON_KEYWORDS.some((k) => lower.includes(k))) return 'amazon';
  if (FLIPKART_KEYWORDS.some((k) => lower.includes(k))) return 'flipkart';
  if (ELECTRONICS_KEYWORDS.some((k) => lower.includes(k))) return 'electronics';
  if (CARD_PAYMENT_KEYWORDS.some((k) => lower.includes(k))) return 'card_payment';
  if (MOBILE_RECHARGE_KEYWORDS.some((k) => lower.includes(k))) return 'mobile_recharge';
  if (SHOPPING_KEYWORDS.some((k) => lower.includes(k))) return 'shopping';
  if (ENTERTAINMENT_KEYWORDS.some((k) => lower.includes(k))) return 'entertainment';
  if (HEALTH_KEYWORDS.some((k) => lower.includes(k))) return 'health';
  if (EDUCATION_KEYWORDS.some((k) => lower.includes(k))) return 'education';
  if (UTILITIES_KEYWORDS.some((k) => lower.includes(k))) return 'utilities';
  return 'pending'; // unrecognized merchant — user categorizes once, then it's remembered
}

function extractAmount(text) {
  for (const pattern of AMOUNT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const amountStr = match[1].replace(/,/g, '');
      const amount = parseFloat(amountStr);
      if (!isNaN(amount) && amount > 0) return amount;
    }
  }
  return null;
}

function extractMerchant(text) {
  for (const pattern of MERCHANT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return match[1].trim();
    }
  }
  return 'Unknown';
}

// Matches a UPI VPA (handle@psp) anywhere in the message body, e.g.
// "9876543210@ybl", "john.doe@okaxis", "merchantname@paytm". Bank debit SMS
// don't contain real email addresses, so this is safe without a stricter
// PSP-suffix allowlist — worst case it just finds nothing (returns null),
// it never blocks parsing.
const VPA_RE = /\b[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,64}\b/;
export function extractVpa(text) {
  const m = (text || '').match(VPA_RE);
  return m ? m[0].toLowerCase() : null;
}

function getTodayString() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Local (not UTC) "YYYY-MM-DD" for a given epoch ms.
function msToDateStr(ms) {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function isDebitSMS(text) {
  const lower = text.toLowerCase();
  const debitKeywords = ['debited', 'debit', 'spent', 'paid', 'purchase', 'payment', 'charged', 'withdrawn'];
  const creditKeywords = ['credited', 'credit received', 'amount credited', 'received'];
  // Must have a debit keyword
  const hasDebit = debitKeywords.some((k) => lower.includes(k));
  // Must NOT be purely a credit
  const hasCredit = creditKeywords.some((k) => lower.includes(k));
  return hasDebit && !hasCredit;
}

// smsTimestampMs is the SMS's actual received time (from the inbox
// provider), used as a fallback for date/time wherever the message body
// itself doesn't carry one — far more accurate than "now", which is
// whenever the user happens to run a scan, possibly days later.
export function parseSMS(rawSMS, sender, smsTimestampMs) {
  if (!rawSMS) return null;

  let result = null;
  const isHdfc = HDFC_SENDER_RE.test(sender || '') || HDFC_SENDER_RE.test(rawSMS);

  if (AMAZON_PAY_SENDER_RE.test(sender || '')) {
    result = parseAmazonPaySms(rawSMS, sender, smsTimestampMs);
  } else if (isHdfc) {
    result = parseHDFCSms(rawSMS, sender, smsTimestampMs);
  } else {
    // Each of these returns null on no match rather than being a dead end —
    // that falls through to the generic path below, so an unrecognized SBI/
    // ICICI/Axis/Kotak/PNB/Union Bank/IndusInd format still gets best-effort
    // parsing instead of being dropped just because the higher-fidelity regex
    // didn't hit.
    const senderUpper = (sender || '').toUpperCase();
    if (SBI_SENDER_RE.test(senderUpper)) {
      result = parseSBISms(rawSMS, sender, smsTimestampMs);
    } else if (ICICI_SENDER_RE.test(senderUpper)) {
      result = parseICICISms(rawSMS, sender, smsTimestampMs);
    } else if (AXIS_SENDER_RE.test(senderUpper)) {
      result = parseAxisSms(rawSMS, sender, smsTimestampMs);
    } else if (KOTAK_SENDER_RE.test(senderUpper)) {
      result = parseKotakSms(rawSMS, sender, smsTimestampMs);
    } else if (PNB_SENDER_RE.test(senderUpper)) {
      result = parsePNBSms(rawSMS, sender, smsTimestampMs);
    } else if (UNIONBANK_SENDER_RE.test(senderUpper)) {
      result = parseUnionBankSms(rawSMS, sender, smsTimestampMs);
    } else if (INDUSIND_SENDER_RE.test(senderUpper)) {
      result = parseIndusIndSms(rawSMS, sender, smsTimestampMs);
    }
  }

  if (!result) {
    // Generic path (any other bank, HDFC with an unmatched format, or one of
    // the named banks above with an unmatched format) has no per-bank
    // template to lean on, so it must pass both gates: a recognizable bank
    // sender, and no promo/OTP/reminder/failed-transaction phrasing anywhere
    // in the message. HDFC already proved itself a real bank sender via
    // HDFC_SENDER_RE above (a stricter, dedicated check), so it doesn't need
    // to also pass looksLikeBankSender's more generic sender-shape test —
    // requiring that too previously left HDFC with *no* fallback at all,
    // meaning any drift in HDFC's own wording just silently dropped the
    // message instead of degrading to best-effort parsing like every other
    // bank already does.
    if (!isHdfc && !looksLikeBankSender(sender)) return null;
    if (NON_GENUINE_RE.test(rawSMS)) return null;
    // Past this point the sender is a real bank and the message isn't an
    // OTP/promo/reminder — a rejection from here on is worth surfacing,
    // since it likely means a genuine transaction got dropped rather than
    // correctly filtered.
    if (!isDebitSMS(rawSMS)) {
      logWarn('sms_parse', `${resolveBankName(sender)}: recognized bank sender, but no debit keyword found — not treated as a spend`, rawSMS);
      return null;
    }

    const amount = extractAmount(rawSMS);
    if (!amount) {
      logWarn('sms_parse', `${resolveBankName(sender)}: looked like a debit but no amount could be extracted`, rawSMS);
      return null;
    }

    const merchant = extractMerchant(rawSMS);
    const category = guessCategory(rawSMS + ' ' + (merchant || ''));
    // Card debits explicitly say "card"; everything else on a bank sender
    // is typically UPI in India, which is why this checks for "card" first.
    const paymentMethod = /\bcard\b/i.test(rawSMS) ? 'credit' : 'upi';
    logInfo('sms_parse', `${resolveBankName(sender)}: parsed (generic) ${paymentMethod} ₹${amount} → ${merchant}`, { category });

    result = {
      pendingId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount,
      merchant,
      date: smsTimestampMs ? msToDateStr(smsTimestampMs) : getTodayString(),
      time: smsTimestampMs ? msToTimeStr(smsTimestampMs) : null,
      category,
      paymentMethod,
      rawSMS,
      sender: sender || 'Unknown',
      bank: resolveBankName(sender),
    };
  }

  // UPI VPA (e.g. "9876543210@ybl", "merchant@okhdfcbank") is a far more
  // stable identifier than the free-text merchant name, which different SMS
  // templates truncate/format differently for the same real-world payee —
  // attaching it here (once, regardless of which path above produced the
  // result) lets storage.js's merchant-category matching key off it too.
  if (result) {
    result.vpa = extractVpa(rawSMS);
  }
  return result;
}

// ─── Retroactive Reclassification ──────────────────────────────────────────
// guessCategory()'s keyword lists get expanded over time (e.g. adding
// EDUCATION_KEYWORDS), but that only changes what *new* SMS get classified
// as going forward — it doesn't touch items already sitting in the Pending
// queue or already-accepted expenses that were parsed before the keywords
// existed. This re-runs the current guessCategory() against both, so app
// updates that improve detection actually fix the backlog instead of only
// helping new transactions. Returns { queueUpdated, expensesUpdated }.
export async function reclassifyPendingSMS() {
  let queueUpdated = 0;
  try {
    const queue = await getPendingSMSExpenses();
    const updatedQueue = queue.map((item) => {
      if (item.category !== 'pending') return item;
      const newCategory = guessCategory(`${item.rawSMS || ''} ${item.merchant || ''}`);
      if (newCategory === 'pending') return item;
      queueUpdated++;
      return { ...item, category: newCategory };
    });
    if (queueUpdated > 0) {
      await AsyncStorage.setItem(PENDING_SMS_KEY, JSON.stringify(updatedQueue));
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
