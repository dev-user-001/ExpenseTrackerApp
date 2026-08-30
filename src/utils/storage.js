import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTodayString } from '../theme';

// ─── Keys ────────────────────────────────────────────────────────────────────
const EXPENSES_KEY      = '@expenses';
const CREDIT_CARDS_KEY  = '@credit_cards';
const SETTINGS_KEY      = '@settings';
const INCOME_KEY        = '@income';
const TRIPS_KEY         = '@trips';
const TRIP_EXPENSES_KEY = '@trip_expenses'; // separate package for trip-specific expenses
const MERCHANT_CATEGORIES_KEY = '@merchant_categories'; // learned merchant/person -> category
const CARD_DUE_ALERT_KEY = '@card_due_alert_last_shown'; // YYYY-MM-DD the due-date popup last fired

// Schema version — bump when data shape changes so imports can migrate
export const SCHEMA_VERSION = 3;

// ─── Helpers ─────────────────────────────────────────────────────────────────
export function generateId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// ─── Regular Expenses ─────────────────────────────────────────────────────────
export async function getExpenses() {
  try {
    const raw = await AsyncStorage.getItem(EXPENSES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveExpense(expense) {
  try {
    const expenses = await getExpenses();
    if (expense.id) {
      const idx = expenses.findIndex((e) => e.id === expense.id);
      if (idx >= 0) expenses[idx] = expense;
      else expenses.unshift(expense);
    } else {
      expenses.unshift({ ...expense, id: generateId() });
    }
    await AsyncStorage.setItem(EXPENSES_KEY, JSON.stringify(expenses));
    return true;
  } catch {
    return false;
  }
}

export async function deleteExpense(id) {
  try {
    const expenses = await getExpenses();
    await AsyncStorage.setItem(EXPENSES_KEY, JSON.stringify(expenses.filter((e) => e.id !== id)));
    return true;
  } catch {
    return false;
  }
}

// ─── Merchant Category Memory ──────────────────────────────────────────────
// Remembers which category the user picked the last time they categorized
// a given merchant/person, so future SMS-detected spends from the same
// party are auto-categorized instead of landing in Pending again.
export function normalizeMerchantKey(merchant) {
  return String(merchant || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,:;]+$/, '') // trailing punctuation left over from regex capture boundaries
    .trim();
}

// Different SMS templates (different banks, or HDFC's own format vs the
// generic bank path) capture the same real-world payee's name to different
// exact strings — one might include a trailing word the other truncates,
// or stop a character earlier/later. An exact-key match on
// normalizeMerchantKey() alone silently treats these as unrelated merchants,
// which is why a person like "Anis Fathima S" can end up with some
// transactions auto-categorized and others stuck Pending even though a
// human would obviously call them the same payee. This allows a
// whole-word-boundary containment match as a fallback — "ANIS FATHIMA" is
// treated as the same payee as "ANIS FATHIMA S" — while requiring at least
// 6 characters so short/generic fragments (e.g. a lone "S") can't match too
// broadly.
function merchantKeyContains(shortKey, longKey) {
  const shortWords = shortKey.split(' ');
  const longWords = longKey.split(' ');
  if (shortWords.length > longWords.length) return false;
  for (let i = 0; i <= longWords.length - shortWords.length; i++) {
    if (longWords.slice(i, i + shortWords.length).join(' ') === shortKey) return true;
  }
  return false;
}

export function merchantKeysMatch(a, b) {
  const ka = normalizeMerchantKey(a);
  const kb = normalizeMerchantKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (ka.length < 6 || kb.length < 6) return false;
  return merchantKeyContains(ka, kb) || merchantKeyContains(kb, ka);
}

export async function getMerchantCategoryMap() {
  try {
    const raw = await AsyncStorage.getItem(MERCHANT_CATEGORIES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// UPI VPA (e.g. "9876543210@ybl") stored under its own "VPA:" prefix in the
// same flat map — it's a stable identifier, unlike the free-text merchant
// name different SMS templates format differently for the same real payee.
// Kept internal to this matching logic (not surfaced in the "Manage Learned
// Categories" screen, which only lists name-based keys) to keep that UI
// simple; it just makes matching quietly smarter.
function normalizeVpaKey(vpa) {
  const v = String(vpa || '').trim().toLowerCase();
  return v ? `VPA:${v}` : null;
}

export async function getMerchantCategory(merchant, vpa) {
  const map = await getMerchantCategoryMap();
  // VPA is checked first — it's an exact stable identifier, more trustworthy
  // than the fuzzy name-containment match below.
  const vpaKey = normalizeVpaKey(vpa);
  if (vpaKey && map[vpaKey]) return map[vpaKey];

  const key = normalizeMerchantKey(merchant);
  if (!key) return null;
  if (map[key]) return map[key];
  // Fallback: no exact key, but an existing learned merchant might be a
  // name-variant of this one (see merchantKeysMatch above).
  const match = Object.keys(map).find(
    (storedKey) => !storedKey.startsWith('VPA:') && merchantKeysMatch(storedKey, key)
  );
  return match ? map[match] : null;
}

export async function setMerchantCategory(merchant, categoryId, vpa) {
  const key = normalizeMerchantKey(merchant);
  if (!key || !categoryId) return false;
  try {
    const map = await getMerchantCategoryMap();
    map[key] = categoryId;
    const vpaKey = normalizeVpaKey(vpa);
    if (vpaKey) map[vpaKey] = categoryId;
    await AsyncStorage.setItem(MERCHANT_CATEGORIES_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

// Forgets a learned merchant->category mapping (the "Manage Learned
// Categories" screen) — future SMS from that merchant fall back to
// guessCategory()'s keyword match (or Pending) again, same as before it was
// ever learned. `merchant` may be a raw name or an already-normalized key;
// normalizing again is a no-op either way.
export async function deleteMerchantCategory(merchant) {
  const key = normalizeMerchantKey(merchant);
  if (!key) return false;
  try {
    const map = await getMerchantCategoryMap();
    delete map[key];
    await AsyncStorage.setItem(MERCHANT_CATEGORIES_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

// Applies a newly-picked category to every other still-"Pending" expense from
// the same merchant/person, so categorizing one backfills the rest instead of
// only affecting SMS detections that arrive afterward. Returns the count updated.
export async function recategorizeMerchantExpenses(merchant, categoryId, excludeId, vpa) {
  const key = normalizeMerchantKey(merchant);
  if (!key || !categoryId) return 0;
  const vpaKey = normalizeVpaKey(vpa);
  try {
    const expenses = await getExpenses();
    let count = 0;
    const updated = expenses.map((e) => {
      if (e.id === excludeId || e.category !== 'pending') return e;
      const nameMatch = merchantKeysMatch(e.merchant, key);
      const vpaMatch = vpaKey && e.vpa && normalizeVpaKey(e.vpa) === vpaKey;
      if (nameMatch || vpaMatch) {
        count++;
        return { ...e, category: categoryId };
      }
      return e;
    });
    if (count > 0) {
      await AsyncStorage.setItem(EXPENSES_KEY, JSON.stringify(updated));
    }
    return count;
  } catch {
    return 0;
  }
}

// ─── Trip Expenses (separate package — only accessible from trips) ────────────
export async function getTripExpenses(tripId) {
  try {
    const raw = await AsyncStorage.getItem(TRIP_EXPENSES_KEY);
    const all = raw ? JSON.parse(raw) : [];
    return tripId ? all.filter((e) => e.tripId === tripId) : all;
  } catch {
    return [];
  }
}

export async function saveTripExpense(expense) {
  try {
    const raw = await AsyncStorage.getItem(TRIP_EXPENSES_KEY);
    const all = raw ? JSON.parse(raw) : [];
    if (expense.id) {
      const idx = all.findIndex((e) => e.id === expense.id);
      if (idx >= 0) all[idx] = expense;
      else all.unshift(expense);
    } else {
      all.unshift({ ...expense, id: generateId() });
    }
    await AsyncStorage.setItem(TRIP_EXPENSES_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export async function deleteTripExpense(id) {
  try {
    const raw = await AsyncStorage.getItem(TRIP_EXPENSES_KEY);
    const all = raw ? JSON.parse(raw) : [];
    await AsyncStorage.setItem(TRIP_EXPENSES_KEY, JSON.stringify(all.filter((e) => e.id !== id)));
    return true;
  } catch {
    return false;
  }
}

// Delete all trip expenses when a trip is deleted
export async function deleteTripExpenses(tripId) {
  try {
    const raw = await AsyncStorage.getItem(TRIP_EXPENSES_KEY);
    const all = raw ? JSON.parse(raw) : [];
    await AsyncStorage.setItem(TRIP_EXPENSES_KEY, JSON.stringify(all.filter((e) => e.tripId !== tripId)));
    return true;
  } catch {
    return false;
  }
}

// ─── Trips ───────────────────────────────────────────────────────────────────
export async function getTrips() {
  try {
    const raw = await AsyncStorage.getItem(TRIPS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveTrip(trip) {
  try {
    const trips = await getTrips();
    if (trip.id) {
      const idx = trips.findIndex((t) => t.id === trip.id);
      if (idx >= 0) trips[idx] = trip;
      else trips.unshift(trip);
    } else {
      trips.unshift({ ...trip, id: generateId() });
    }
    await AsyncStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
    return true;
  } catch {
    return false;
  }
}

export async function deleteTrip(id) {
  try {
    const trips = await getTrips();
    await AsyncStorage.setItem(TRIPS_KEY, JSON.stringify(trips.filter((t) => t.id !== id)));
    await deleteTripExpenses(id); // cascade delete trip expenses
    return true;
  } catch {
    return false;
  }
}

// ─── Credit Cards ─────────────────────────────────────────────────────────────
export async function getCreditCards() {
  try {
    const raw = await AsyncStorage.getItem(CREDIT_CARDS_KEY);
    const cards = raw ? JSON.parse(raw) : [];
    // Cards saved before the opening-balance rework only carry the old
    // manual `outstanding` number and no baselineDate. Pin baselineDate to
    // today rather than the card's real (possibly months-old) creation
    // date — we have no way to know whether that manual number already
    // accounts for spends made since then, so backdating the baseline
    // would risk double-counting them on top of it.
    let changed = false;
    const migrated = cards.map((c) => {
      if (c.baselineDate) return c;
      changed = true;
      return {
        ...c,
        openingBalance: c.openingBalance != null ? c.openingBalance : (c.outstanding || 0),
        baselineDate: getTodayString(),
      };
    });
    if (changed) await AsyncStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify(migrated));
    return migrated;
  } catch {
    return [];
  }
}

export async function saveCreditCard(card) {
  try {
    const cards = await getCreditCards();
    if (card.id) {
      const idx = cards.findIndex((c) => c.id === card.id);
      if (idx >= 0) cards[idx] = card;
      else cards.push(card);
    } else {
      cards.push({ ...card, id: generateId() });
    }
    await AsyncStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify(cards));
    return true;
  } catch {
    return false;
  }
}

export async function deleteCreditCard(id) {
  try {
    const cards = await getCreditCards();
    await AsyncStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify(cards.filter((c) => c.id !== id)));
    return true;
  } catch {
    return false;
  }
}

// Expenses predate cardId on a single-card household are unambiguous — there's
// only one card they could belong to, so we attribute them for the purpose of
// this calculation. With 2+ cards there's no honest way to guess which one, so
// they're left unattributed entirely rather than risk crediting the wrong card.
function resolveCardId(expense, allCards) {
  if (expense.cardId) return expense.cardId;
  if (allCards.length === 1) return allCards[0].id;
  return null;
}

// Live outstanding balance for a card, derived on the fly instead of stored,
// so it can never drift out of sync with the actual expense ledger: opening
// balance (whatever was owed before tracking started) plus every linked
// credit-card spend on/after baselineDate, minus every linked card_payment
// (bill payment) on/after baselineDate. Clamped at 0 — a card can't be owed
// negative money even if payments overshoot what was actually outstanding.
export function computeCardOutstanding(card, expenses, allCards) {
  const opening = parseFloat(card.openingBalance != null ? card.openingBalance : card.outstanding) || 0;
  const baseline = card.baselineDate || getTodayString();
  let total = opening;
  for (const e of expenses) {
    if (!e.date || e.date < baseline) continue;
    if (resolveCardId(e, allCards) !== card.id) continue;
    const amt = parseFloat(e.amount) || 0;
    if (e.category === 'card_payment') total -= amt;
    else if (e.paymentMethod === 'credit') total += amt;
  }
  return Math.max(0, total);
}

// Popup fires at most once per day (not once per app open) so an unpaid
// due doesn't nag on every launch, but still resurfaces daily until paid.
export async function getLastCardDueAlertDate() {
  try {
    return await AsyncStorage.getItem(CARD_DUE_ALERT_KEY);
  } catch {
    return null;
  }
}

export async function setLastCardDueAlertDate(dateStr) {
  try {
    await AsyncStorage.setItem(CARD_DUE_ALERT_KEY, dateStr);
    return true;
  } catch {
    return false;
  }
}

// ─── Settings ─────────────────────────────────────────────────────────────────
const DEFAULT_SETTINGS = {
  userName: '',
  monthlyBudget: 0,
  incomeTabEnabled: false,
  themeMode: 'light',
  smsAutoDetect: true,
  useAiSmsParsing: false,
  geminiApiKey: '',
  openrouterApiKey: '',
};

export async function getSettings() {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings) {
  try {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

// ─── Income ──────────────────────────────────────────────────────────────────
export async function getIncome() {
  try {
    const raw = await AsyncStorage.getItem(INCOME_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveIncome(income) {
  try {
    const list = await getIncome();
    if (income.id) {
      const idx = list.findIndex((i) => i.id === income.id);
      if (idx >= 0) list[idx] = income;
      else list.unshift(income);
    } else {
      list.unshift({ ...income, id: generateId() });
    }
    await AsyncStorage.setItem(INCOME_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export async function deleteIncome(id) {
  try {
    const list = await getIncome();
    await AsyncStorage.setItem(INCOME_KEY, JSON.stringify(list.filter((i) => i.id !== id)));
    return true;
  } catch {
    return false;
  }
}

// ─── Migration ────────────────────────────────────────────────────────────────
export async function runMigration() {
  try {
    const expenses = await getExpenses();
    let changed = false;
    const migrated = expenses.map((e) => {
      if (!e.id) { changed = true; return { ...e, id: generateId() }; }
      return e;
    });
    if (changed) await AsyncStorage.setItem(EXPENSES_KEY, JSON.stringify(migrated));
    return { migrated: changed, count: migrated.length };
  } catch (err) {
    return { migrated: false, error: err.message };
  }
}

// ─── Export / Import ──────────────────────────────────────────────────────────

const APP_KEYS = [
  EXPENSES_KEY, CREDIT_CARDS_KEY, SETTINGS_KEY,
  INCOME_KEY, TRIPS_KEY, TRIP_EXPENSES_KEY, MERCHANT_CATEGORIES_KEY,
];

// Canonical name → current storage key
const KEY_MAP = {
  expenses:           EXPENSES_KEY,
  creditCards:        CREDIT_CARDS_KEY,
  settings:           SETTINGS_KEY,
  income:             INCOME_KEY,
  trips:              TRIPS_KEY,
  tripExpenses:       TRIP_EXPENSES_KEY,
  merchantCategories: MERCHANT_CATEGORIES_KEY,
};

// All legacy keys from old versions
const LEGACY_KEY_MAP = {
  '@expenses_v2':      EXPENSES_KEY,
  '@credit_cards_v2':  CREDIT_CARDS_KEY,
  '@income_v2':        INCOME_KEY,
  '@settings_v2':      SETTINGS_KEY,
};

export async function exportAllData() {
  try {
    const pairs = await AsyncStorage.multiGet(APP_KEYS);
    const data = {};
    pairs.forEach(([k, v]) => {
      if (v !== null) {
        try { data[k] = JSON.parse(v); } catch { data[k] = v; }
      }
    });

    // Per-collection counts for display
    const summary = {
      expenses:     (data[EXPENSES_KEY] || []).length,
      tripExpenses: (data[TRIP_EXPENSES_KEY] || []).length,
      trips:        (data[TRIPS_KEY] || []).length,
      cards:        (data[CREDIT_CARDS_KEY] || []).length,
      income:       (data[INCOME_KEY] || []).length,
    };

    return {
      success: true,
      schemaVersion: SCHEMA_VERSION,  // v3 — importable by any future version
      appName: 'ExpenseTrackerPro',
      exportedAt: new Date().toISOString(),
      keyMap: KEY_MAP,
      summary,
      data,
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function importAllData(rawData, backupKeyMap, backupSchemaVersion) {
  try {
    // Build reverse map: old storage key → current storage key
    const reverseMap = { ...LEGACY_KEY_MAP };
    if (backupKeyMap && typeof backupKeyMap === 'object') {
      Object.entries(backupKeyMap).forEach(([name, oldKey]) => {
        const currentKey = KEY_MAP[name];
        if (currentKey) reverseMap[oldKey] = currentKey;
      });
    }

    const data = {};
    Object.entries(rawData).forEach(([k, v]) => {
      const mappedKey = reverseMap[k] || k;
      if (!APP_KEYS.includes(mappedKey) || v == null) return;
      data[mappedKey] = v;
    });

    // ── Schema migrations ────────────────────────────────────────────────────
    const fromVersion = backupSchemaVersion || 1;

    // v1/v2 → v3: normalize settings.name → settings.userName
    if (data[SETTINGS_KEY] && typeof data[SETTINGS_KEY] === 'object') {
      const s = data[SETTINGS_KEY];
      if (s.name !== undefined && s.userName === undefined) {
        s.userName = s.name;
        delete s.name;
      }
    }

    // v1/v2 → v3: expenses that had tripId move to trip_expenses storage
    if (fromVersion < 3 && data[EXPENSES_KEY]) {
      const regular = [];
      const tripExp = data[TRIP_EXPENSES_KEY] ? [...data[TRIP_EXPENSES_KEY]] : [];
      data[EXPENSES_KEY].forEach((e) => {
        if (e.tripId) {
          tripExp.push(e);
        } else {
          regular.push(e);
        }
      });
      data[EXPENSES_KEY] = regular;
      data[TRIP_EXPENSES_KEY] = tripExp;
    }

    const pairs = Object.entries(data).map(([k, v]) => [
      k, typeof v === 'string' ? v : JSON.stringify(v),
    ]);

    if (pairs.length === 0) {
      return { success: false, error: 'No valid app data found in backup.' };
    }

    await AsyncStorage.multiSet(pairs);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function deleteAllData() {
  try {
    // Learned merchant -> category mappings are categorization *knowledge*,
    // not a transaction record — "delete all data" means expenses/cards/
    // settings, not this, so it survives the wipe and gets restored after.
    const merchantCategories = await AsyncStorage.getItem(MERCHANT_CATEGORIES_KEY);
    await AsyncStorage.clear();
    if (merchantCategories !== null) {
      await AsyncStorage.setItem(MERCHANT_CATEGORIES_KEY, merchantCategories);
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}
