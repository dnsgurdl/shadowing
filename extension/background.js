import { mergeDecks, dueItems, replaceItem, recordAttempt } from './lib/deck.js';
import { applyResult } from './lib/srs.js';
import { ensureFile, readDeck, writeDeck } from './lib/drive.js';
import { today } from './lib/dates.js';
import { buildSituationPrompt, SITUATION_SCHEMA, buildCheckPrompt, CHECK_SCHEMA, parseCheck, isPass } from './lib/drill-ai.js';
import { callClaude, aiErrorMessage, withRetry, MODEL } from './lib/claude.js';
import { chunkCues, buildStudyPrompt, parseStudyResult, mergeChunkResults, resumeResults, estimateChunkChars, chunkFraction, studyPercent, STUDY_SCHEMA } from './lib/study.js';

export async function ask(prompt, schema, { effort, onText } = {}) {
  const { claudeKey, claudeModel } = await chrome.storage.local.get(['claudeKey', 'claudeModel']);
  if (!claudeKey) throw new Error('설정 페이지에서 Claude API 키를 넣어주세요.');
  try { return await withRetry(() => callClaude({ apiKey: claudeKey, model: claudeModel || MODEL, prompt, schema, effort, onText })); }
  catch (e) { throw new Error(aiErrorMessage(e)); }
}

const handlers = {
  async getStudy({ videoId }) {
    const key = `study:${videoId}`;
    return (await chrome.storage.local.get(key))[key] || null;
  },

  async study({ videoId, title, cues, fresh }, sender) {
    const chunks = chunkCues(cues);
    const partialKey = `studyPartial:${videoId}`;
    if (fresh) await chrome.storage.local.remove(partialKey); // re-analyze: ignore old partial chunks; old study:<id> stays until the new one is saved
    const results = [...resumeResults((await chrome.storage.local.get(partialKey))[partialKey], chunks.length)];
    const frac = results.map(() => 1); // finished chunks count as 1; in-flight ones as received/expected chars
    let last = 0;
    const progress = (force) => {
      if (!force && Date.now() - last < 400) return; // throttle tab messages while text streams in
      last = Date.now();
      if (sender.tab?.id) chrome.tabs.sendMessage(sender.tab.id, { type: 'studyProgress', videoId, done: results.length, total: chunks.length, percent: studyPercent(frac, chunks.length) }).catch(() => {});
    };
    progress(true);
    const PARALLEL = 8; // shortcut: fixed batch size (30-min video = 1 round); 429s just wait and retry, lower it if they show up often
    while (results.length < chunks.length) {
      const base = results.length;
      const batch = chunks.slice(base, base + PARALLEL);
      results.push(...await Promise.all(batch.map(async (c, j) => {
        const expected = estimateChunkChars(c);
        const onText = (n) => { frac[base + j] = chunkFraction(n, expected); progress(); };
        const r = parseStudyResult(await ask(buildStudyPrompt(c, { title }), STUDY_SCHEMA, { effort: 'medium', onText }));
        frac[base + j] = 1; progress(true);
        return r;
      })));
      await chrome.storage.local.set({ [partialKey]: { total: chunks.length, results } }); // survive worker restarts / quota errors
      progress(true);
    }
    const data = { ...mergeChunkResults(results), title, createdAt: Date.now() };
    await chrome.storage.local.set({ [`study:${videoId}`]: data }); // only after every chunk succeeded
    await chrome.storage.local.remove(partialKey);
    return { ok: true, data };
  },
};

export function register(name, fn) { handlers[name] = fn; }

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  Promise.resolve()
    .then(() => h(msg, sender))
    .then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});

// Deck storage (local). Task 7 adds Drive sync behind these same messages.

export async function loadLocalDeck() {
  return (await chrome.storage.local.get('deck')).deck || { version: 1, items: [] };
}
export async function storeLocalDeck(incoming) {
  const merged = mergeDecks(await loadLocalDeck(), incoming); // merge so concurrent pages never clobber each other
  await chrome.storage.local.set({ deck: merged });
  updateBadge(merged);
  scheduleSync();
  return merged;
}
register('getDeck', () => { scheduleSync(); return loadLocalDeck(); });
register('saveDeck', async ({ deck }) => ({ ok: true, deck: await storeLocalDeck(deck) }));

// Drills
register('drillPrompt', async ({ item }) => ({ ok: true, situation: (await ask(buildSituationPrompt(item), SITUATION_SCHEMA)).situation }));
register('drillCheck', async ({ item, mode, situation, answer }) => {
  const check = parseCheck(await ask(buildCheckPrompt(item, { mode, situation, answer }), CHECK_SCHEMA));
  return { ok: true, check, passed: isPass(check) };
});
register('drillResult', async ({ itemId, passed, attempt }) => {
  const deck = await loadLocalDeck();
  const item = deck.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: '항목을 찾을 수 없어요.' };
  return { ok: true, deck: await storeLocalDeck(replaceItem(deck, recordAttempt(applyResult(item, passed, today()), attempt))) };
});

// Badge + review page
async function updateBadge(deck) {
  const n = dueItems(deck || await loadLocalDeck(), today()).length;
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#2f6bff' });
}
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('review.html') }));
chrome.alarms.create('hourly', { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'hourly') updateBadge(); });
chrome.runtime.onStartup.addListener(() => updateBadge());
chrome.runtime.onInstalled.addListener(() => updateBadge());

// Google Drive sync: local copy is the working copy; Drive file is merged in (newer updatedAt wins per item).
const getToken = (interactive) => new Promise((resolve, reject) => {
  chrome.identity.getAuthToken({ interactive }, (t) => {
    const err = chrome.runtime.lastError;
    if (err || !t) reject(new Error(err?.message || 'no token')); else resolve(typeof t === 'string' ? t : t.token);
  });
});

let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(false).catch(() => {}), 5000);
}

async function setSyncStatus(ok, message) {
  await chrome.storage.local.set({ syncStatus: { ok, message, at: Date.now() } });
}

export async function syncNow(interactive) {
  const { driveConnected } = await chrome.storage.local.get('driveConnected');
  if (!driveConnected && !interactive) return { ok: false, error: '드라이브 연결 안 됨' };
  for (let attempt = 0; attempt < 2; attempt++) {
    let token;
    try {
      token = await getToken(interactive);
      let { driveFileId } = await chrome.storage.local.get('driveFileId');
      if (!driveFileId) { driveFileId = await ensureFile(token); await chrome.storage.local.set({ driveFileId }); }
      const remote = await readDeck(token, driveFileId);
      let merged = mergeDecks(await loadLocalDeck(), remote);
      await writeDeck(token, driveFileId, merged);
      merged = mergeDecks(await loadLocalDeck(), merged); // keep edits saved during the Drive round-trips
      await chrome.storage.local.set({ deck: merged, driveConnected: true });
      updateBadge(merged);
      await setSyncStatus(true, `동기화 완료 (${merged.items.filter((i) => !i.deleted).length}개)`);
      return { ok: true };
    } catch (e) {
      if (e.status === 401 && token && attempt === 0) { await chrome.identity.removeCachedAuthToken({ token }); continue; }
      if (e.status === 404) { await chrome.storage.local.remove('driveFileId'); if (attempt === 0) continue; }
      await setSyncStatus(false, `동기화 실패: ${e.message}`); // local deck stays intact
      return { ok: false, error: e.message };
    }
  }
}

register('driveConnect', () => syncNow(true));
register('driveSync', () => syncNow(false));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'hourly') syncNow(false).catch(() => {}); });

// Downloads (service workers have no Blob URLs, so use a data: URL)
register('download', async ({ filename, text, mime = 'text/markdown' }) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await chrome.downloads.download({ url: `data:${mime};charset=utf-8;base64,${btoa(bin)}`, filename, saveAs: false });
  return { ok: true };
});
