// The owner's AI keys, locked with an entry code, so people sharing the app never handle keys.
// The locked file is public. Only the code's length protects it, so codes are always generated, never chosen.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // 32 characters, without I L O U
const toText = (bytes) => btoa(String.fromCharCode(...bytes));
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

export const makeCode = () => [...random(20)].map((b) => ABC[b % 32]).join('').replace(/.{4}(?=.)/g, '$&-');

async function aesKey(code, salt) {
  const clean = code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clean), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lockKeys(keys, code) {
  const salt = random(16), iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(code, salt), new TextEncoder().encode(JSON.stringify(keys)));
  return { salt: toText(salt), iv: toText(iv), data: toText(new Uint8Array(data)) };
}

export async function unlockKeys({ salt, iv, data }, code) {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(iv) }, await aesKey(code, toBytes(salt)), toBytes(data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { throw new Error('입장 코드가 맞지 않아요. 다시 확인해 주세요.'); }
}
