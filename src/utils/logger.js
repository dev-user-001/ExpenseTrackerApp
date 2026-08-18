// Lightweight diagnostic logger — so a user hitting a UI glitch or a
// mis-parsed transaction can export what actually happened (Settings →
// Export Diagnostics) instead of trying to describe it from memory.
// Deliberately not a general logging framework: fixed ring buffer, no
// external transport, no PII beyond what's already on-device.
import AsyncStorage from '@react-native-async-storage/async-storage';

const LOG_KEY = '@diagnostic_logs';
const MAX_ENTRIES = 300;

let buffer = null; // lazily loaded from AsyncStorage, then kept in memory
let loadPromise = null;

async function ensureLoaded() {
  if (buffer) return buffer;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const raw = await AsyncStorage.getItem(LOG_KEY);
        buffer = raw ? JSON.parse(raw) : [];
      } catch {
        buffer = [];
      }
      return buffer;
    })();
  }
  return loadPromise;
}

function persist() {
  // Fire-and-forget — a lost diagnostic entry isn't worth blocking the UI thread for.
  AsyncStorage.setItem(LOG_KEY, JSON.stringify(buffer)).catch(() => {});
}

async function log(level, tag, message, data) {
  await ensureLoaded();
  const entry = {
    t: Date.now(),
    level, // 'info' | 'warn' | 'error'
    tag,   // short subsystem name, e.g. 'sms_parse', 'render_error'
    message,
    data: data !== undefined ? safeStringifyData(data) : undefined,
  };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.splice(0, buffer.length - MAX_ENTRIES);
  persist();
  if (__DEV__) {
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
    fn(`[${tag}] ${message}`, data ?? '');
  }
}

// Keeps exported logs readable and bounded — long SMS bodies or deep
// objects get truncated rather than blowing up the diagnostics file.
function safeStringifyData(data) {
  try {
    const str = typeof data === 'string' ? data : JSON.stringify(data);
    return str.length > 500 ? `${str.slice(0, 500)}…` : str;
  } catch {
    return String(data);
  }
}

export const logInfo = (tag, message, data) => log('info', tag, message, data);
export const logWarn = (tag, message, data) => log('warn', tag, message, data);
export const logError = (tag, message, data) => log('error', tag, message, data);

export async function getRecentLogs() {
  await ensureLoaded();
  return [...buffer];
}

export async function clearLogs() {
  buffer = [];
  await AsyncStorage.removeItem(LOG_KEY).catch(() => {});
}

function formatEntry(e) {
  const ts = new Date(e.t).toISOString();
  const line = `[${ts}] ${e.level.toUpperCase()} ${e.tag}: ${e.message}`;
  return e.data ? `${line}\n    ${e.data}` : line;
}

export async function formatLogsForExport() {
  const entries = await getRecentLogs();
  if (!entries.length) return 'No diagnostic events recorded yet.';
  return entries.map(formatEntry).join('\n');
}

// Catches uncaught JS exceptions app-wide (native crashes and React render
// errors still need the ErrorBoundary component in App.js — this only
// covers everything else: async callbacks, timers, event handlers).
export function installGlobalErrorLogger() {
  if (typeof ErrorUtils === 'undefined' || !ErrorUtils?.setGlobalHandler) return;
  const previousHandler = ErrorUtils.getGlobalHandler?.();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    logError('uncaught_error', error?.message || 'Unknown error', {
      isFatal,
      stack: error?.stack,
    });
    if (previousHandler) previousHandler(error, isFatal);
  });
}
