/**
 * Simple XOR-stream encryption for personal backup files.
 * Provides confidentiality against casual inspection of the backup file.
 * Not cryptographically hardened — use for personal data protection only.
 */

const MAGIC = 'ETP2026:'; // Prefix verifies correct passphrase on decrypt

// UTF-8 encode a JS string into a byte array
function toBytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    } else {
      bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
  }
  return bytes;
}

// UTF-8 decode a byte array back to a JS string
function fromBytes(bytes) {
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) {
      str += String.fromCharCode(b);
    } else if ((b & 0xE0) === 0xC0 && i + 1 < bytes.length) {
      str += String.fromCharCode(((b & 0x1F) << 6) | (bytes[++i] & 0x3F));
    } else if ((b & 0xF0) === 0xE0 && i + 2 < bytes.length) {
      str += String.fromCharCode(((b & 0x0F) << 12) | ((bytes[++i] & 0x3F) << 6) | (bytes[++i] & 0x3F));
    }
  }
  return str;
}

// Deterministic key stream derived from passphrase
function makeKeyStream(passphrase, length) {
  const kb = toBytes(passphrase);
  const stream = new Array(length);
  let h = 0x5A;
  for (let i = 0; i < length; i++) {
    h = ((h << 3) ^ (h >>> 5) ^ kb[i % kb.length] ^ (i & 0xFF)) & 0xFF;
    stream[i] = h ^ kb[(i * 7 + 3) % kb.length];
  }
  return stream;
}

/**
 * Encrypt a JSON string with a passphrase.
 * Returns a hex string representing the ciphertext.
 */
export function encryptBackup(json, passphrase) {
  const plain = MAGIC + json;
  const bytes = toBytes(plain);
  const ks = makeKeyStream(passphrase, bytes.length);
  return bytes.map((b, i) => (b ^ ks[i]).toString(16).padStart(2, '0')).join('');
}

/**
 * Decrypt a hex ciphertext with the passphrase.
 * Returns the original JSON string, or null if the passphrase is wrong.
 */
export function decryptBackup(hex, passphrase) {
  try {
    if (!hex || hex.length % 2 !== 0) return null;
    const enc = [];
    for (let i = 0; i < hex.length; i += 2) {
      enc.push(parseInt(hex.substring(i, i + 2), 16));
    }
    const ks = makeKeyStream(passphrase, enc.length);
    const plain = fromBytes(enc.map((b, i) => b ^ ks[i]));
    if (!plain.startsWith(MAGIC)) return null; // Wrong passphrase
    return plain.slice(MAGIC.length);
  } catch {
    return null;
  }
}
