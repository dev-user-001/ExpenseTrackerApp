// theme.js — Color palette, categories, card gradients, and shared helpers
//
// Clean/flat direction: a neutral flat blue primary (not indigo/violet) on a
// light, neutral-gray surface by default — softer and less "dark app" than
// the previous bold-gradient reskin. Dark mode stays available (toggle in
// Settings) with a matching, less purple-saturated version of the same
// palette. GRADIENTS (per theme mode) are for hero surfaces — budget card,
// primary CTAs, FABs — everyday chrome (filter chips, calendar cells, tab
// bars) stays solid-color. CATEGORIES/CARD_GRADIENTS intentionally
// untouched — those are already validated for categorical color-blind-safe
// separation (see the comment above CATEGORIES).

export const DARK_COLORS = {
  background: '#0B0E16',
  card: '#151A26',
  primary: '#3B82F6',
  danger: '#F87171',
  success: '#34D399',
  warning: '#FBBF24',
  accent: '#A78BFA',
  textPrimary: '#F5F7FA',
  textSecondary: '#A3ACC2',
  textMuted: '#5B6478',
  border: '#232A3A',
  surface: '#1A2030',
  white: '#FFFFFF',
};

export const LIGHT_COLORS = {
  background: '#F4F6FA',
  card: '#FFFFFF',
  primary: '#2F6FED',
  danger: '#E5484D',
  success: '#12B76A',
  warning: '#F59E0B',
  accent: '#8B5CF6',
  textPrimary: '#111827',
  textSecondary: '#5B6178',
  textMuted: '#9AA1B4',
  border: '#E4E7EE',
  surface: '#EEF1F7',
  white: '#FFFFFF',
};

// Gradient pairs for hero surfaces — budget card, primary buttons, FABs.
// Keyed the same in both modes so callers can do `gradients.primary` without
// branching on theme.
export const DARK_GRADIENTS = {
  primary: ['#3B82F6', '#60A5FA'],
  accent: ['#A78BFA', '#C4B5FD'],
  success: ['#22C55E', '#34D399'],
  danger: ['#F87171', '#FB7185'],
};

export const LIGHT_GRADIENTS = {
  primary: ['#2F6FED', '#4F8CFF'],
  accent: ['#8B5CF6', '#C084FC'],
  success: ['#12B76A', '#34D399'],
  danger: ['#E5484D', '#F87171'],
};

// Colors validated with the dataviz skill's categorical checker (OKLab CVD +
// contrast gates). At 18 categories full all-pairs separation isn't
// achievable (the checker's own docs cap guaranteed separation at ~4 colors),
// so every swatch here is always paired with an icon + text label in the UI —
// that pairing is what carries identity once two hues land close together.
// Amazon/Flipkart keep their real brand colors even where that trips the
// checker's lightness band. "Other" stays deliberately neutral gray as the
// catch-all bucket.
export const CATEGORIES = [
  { id: 'food',            label: 'Food & Dining',  icon: 'restaurant',         color: '#FF6B6B' },
  { id: 'transport',       label: 'Transport',       icon: 'directions-car',     color: '#0288D1' },
  { id: 'shopping',        label: 'Shopping',        icon: 'shopping-bag',       color: '#CE93D8' },
  { id: 'amazon',          label: 'Amazon',          icon: 'shopping-cart',      color: '#FF9900' },
  { id: 'flipkart',        label: 'Flipkart',        icon: 'local-mall',         color: '#2874F0' },
  { id: 'electronics',     label: 'Electronics',     icon: 'devices',            color: '#7E57C2' },
  { id: 'entertainment',   label: 'Entertainment',   icon: 'movie',              color: '#F48FB1' },
  { id: 'health',          label: 'Health',          icon: 'local-hospital',     color: '#00897B' },
  { id: 'utilities',       label: 'Utilities',       icon: 'bolt',               color: '#9E9D24' },
  { id: 'mobile_recharge', label: 'Mobile Recharge', icon: 'phone-android',      color: '#26A69A' },
  { id: 'card_payment',    label: 'Card Payment',    icon: 'credit-card',        color: '#C62828' },
  { id: 'pending_card_payment', label: 'Pending Card Payment', icon: 'pending-actions', color: '#EF6C00' },
  { id: 'education',       label: 'Education',       icon: 'school',             color: '#7986CB' },
  { id: 'groceries',       label: 'Groceries',       icon: 'local-grocery-store',color: '#81C784' },
  { id: 'petrol',          label: 'Petrol',          icon: 'local-gas-station',  color: '#BF5B04' },
  { id: 'cafe',            label: 'Cafe',            icon: 'local-cafe',         color: '#96431A' },
  { id: 'pending',         label: 'Pending',         icon: 'hourglass-empty',    color: '#5B4E96' },
  { id: 'other',           label: 'Other',           icon: 'more-horiz',         color: '#78909C' },
];

// Gradient pairs for credit cards (colorIndex 0–7)
export const CARD_GRADIENTS = [
  ['#1A237E', '#283593'], // Deep blue
  ['#880E4F', '#AD1457'], // Deep pink
  ['#1B5E20', '#2E7D32'], // Deep green
  ['#4A148C', '#6A1B9A'], // Deep purple
  ['#E65100', '#EF6C00'], // Deep orange
  ['#006064', '#00838F'], // Deep teal
  ['#37474F', '#455A64'], // Blue grey
  ['#212121', '#424242'], // Dark grey
];

export const CURRENCY_SYMBOL = '₹';

export function formatCurrency(amount) {
  const num = parseFloat(amount) || 0;
  return `${CURRENCY_SYMBOL}${num.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function getCategoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
}

export function getDaysUntilDue(dueDay) {
  if (!dueDay) return null;
  const today = new Date();
  const currentDay = today.getDate();
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();

  let dueDate = new Date(currentYear, currentMonth, dueDay);
  if (currentDay > dueDay) {
    // Due date already passed this month — next month
    dueDate = new Date(currentYear, currentMonth + 1, dueDay);
  }

  const diffMs = dueDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return diffDays;
}

export function getTodayString() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// 24h "HH:mm", matching the format TimePicker stores/consumes.
export function getCurrentTimeString() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateDisplay(dateStr) {
  if (!dateStr) return '';
  try {
    const [yyyy, mm, dd] = dateStr.split('-');
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return `${dd} ${months[parseInt(mm, 10) - 1]} ${yyyy}`;
  } catch {
    return dateStr;
  }
}
