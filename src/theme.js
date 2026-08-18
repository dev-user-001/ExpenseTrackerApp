// theme.js — Color palette, categories, card gradients, and shared helpers
//
// Bold/vibrant direction: higher-saturation primary/accent/functional colors
// than the old muted palette, plus GRADIENTS (per theme mode) for hero
// surfaces — budget card, primary CTAs, FABs. Everyday chrome (filter chips,
// calendar cells, tab bars) stays solid-color on purpose; it just inherits
// the punchier `primary`/`accent` below, since a gradient on every small
// control would read as noisy rather than bold. CATEGORIES/CARD_GRADIENTS
// intentionally untouched — those are already validated for categorical
// color-blind-safe separation (see the comment above CATEGORIES).

export const DARK_COLORS = {
  background: '#0A0B16',
  card: '#141530',
  primary: '#5B6EFF',
  danger: '#FF4D6D',
  success: '#2FE6A8',
  warning: '#FFB454',
  accent: '#C264FF',
  textPrimary: '#FFFFFF',
  textSecondary: '#9AA3C7',
  textMuted: '#4E5680',
  border: '#242754',
  surface: '#181A3A',
  white: '#FFFFFF',
};

export const LIGHT_COLORS = {
  background: '#F5F4FF',
  card: '#FFFFFF',
  primary: '#4536E8',
  danger: '#E11D48',
  success: '#059669',
  warning: '#F59E0B',
  accent: '#9333EA',
  textPrimary: '#100D2E',
  textSecondary: '#4C5175',
  textMuted: '#9CA1C7',
  border: '#E2DFFB',
  surface: '#EEECFF',
  white: '#FFFFFF',
};

// Gradient pairs for hero surfaces — budget card, primary buttons, FABs.
// Keyed the same in both modes so callers can do `gradients.primary` without
// branching on theme.
export const DARK_GRADIENTS = {
  primary: ['#6C63FF', '#3D5AFE'],
  accent: ['#FF5DA2', '#FF8A5B'],
  success: ['#2FE6A8', '#12B886'],
  danger: ['#FF6B8B', '#E8305A'],
};

export const LIGHT_GRADIENTS = {
  primary: ['#4F46E5', '#7C3AED'],
  accent: ['#DB2777', '#EA580C'],
  success: ['#059669', '#10B981'],
  danger: ['#E11D48', '#F43F5E'],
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
