// Same shape as chrome.storage.local, kept in this browser only. IndexedDB, because localStorage stops at 5 MB.
const list = (keys) => (Array.isArray(keys) ? keys : [keys]);
const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

let db;
const open = () => (db ||= new Promise((ok, no) => {
  const req = indexedDB.open('shadowing', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => ok(req.result);
  req.onerror = () => { db = null; no(req.error); };
}));
async function write(fn) {
  const tx = (await open()).transaction('kv', 'readwrite');
  fn(tx.objectStore('kv'));
  await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error || new Error('저장 공간이 부족해요.')); });
}

// shortcut: captions and studies are never deleted, add a clean-up if a phone runs low on space.
export const store = {
  async get(keys) {
    const kv = (await open()).transaction('kv').objectStore('kv');
    const pairs = await Promise.all(list(keys).map(async (k) => [k, await done(kv.get(k))]));
    return Object.fromEntries(pairs.filter(([, v]) => v !== undefined));
  },
  set: (obj) => write((kv) => { for (const [k, v] of Object.entries(obj)) kv.put(v, k); }),
  remove: (keys) => write((kv) => { for (const k of list(keys)) kv.delete(k); }),
};

export function memoryStore() {
  const m = new Map();
  return {
    get: async (keys) => Object.fromEntries(list(keys).filter((k) => m.has(k)).map((k) => [k, structuredClone(m.get(k))])),
    set: async (obj) => { for (const [k, v] of Object.entries(obj)) m.set(k, structuredClone(v)); },
    remove: async (keys) => { for (const k of list(keys)) m.delete(k); },
  };
}
