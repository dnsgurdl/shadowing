// Stand-in for the chrome.* calls that extension/background.js and drill/drill.js make,
// so the web app runs the same code as the extension.
const none = { addListener() {} };

export function installChrome({ store, getToken, dropToken }) {
  const listeners = new Set();
  const deliver = (msg, reply) => {
    let taken = false;
    for (const l of [...listeners]) if (l(structuredClone(msg), { tab: { id: 1 } }, reply) === true) taken = true;
    return taken;
  };
  const chrome = {
    storage: { local: store },
    runtime: {
      lastError: null,
      onMessage: { addListener: (l) => listeners.add(l), removeListener: (l) => listeners.delete(l) },
      onStartup: none, onInstalled: none,
      sendMessage: (msg) => new Promise((ok, no) => { if (!deliver(msg, ok)) no(new Error(`모르는 요청: ${msg?.type}`)); }),
      getURL: (path) => new URL(`../extension/${path}`, import.meta.url).href,
    },
    tabs: { sendMessage: async (_id, msg) => { deliver(msg, () => {}); }, create() {} },
    identity: {
      getAuthToken: (_opts, cb) => { getToken().then((t) => cb(t), (e) => {
        chrome.runtime.lastError = e;
        try { cb(); } finally { chrome.runtime.lastError = null; }
      }); },
      removeCachedAuthToken: () => dropToken(),
    },
    action: { onClicked: none, async setBadgeText() {}, async setBadgeBackgroundColor() {} },
    alarms: { onAlarm: none, create() {} },
    downloads: { async download() {} },
  };
  Object.defineProperty(globalThis, 'chrome', { value: chrome, configurable: true, writable: true }); // mobile Chrome already has a window.chrome
}
