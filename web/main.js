import { installChrome } from './chrome-shim.js';
import { store } from './store.js';
import { savedToken, dropToken } from './google-token.js';
import { parseVideoId } from './link.js';
import { mountWatch } from './watch.js';
import { mountSettings, syncDrive } from './settings.js';
import { h } from '../extension/panel/dom.js';
import { dueItems } from '../extension/lib/deck.js';
import { today } from '../extension/lib/dates.js';
import { runReview } from '../extension/drill/drill.js';

installChrome({ store, getToken: savedToken, dropToken });
await import('../extension/background.js');

const root = document.getElementById('app');
const LINK_ERROR = '유튜브 영상 링크를 붙여넣어 주세요.';
let screen = null, notice = '';

// Opened from Android's share menu: /?title=…&text=…&url=…
const shared = new URLSearchParams(location.search);
if (['url', 'text', 'title'].some((k) => shared.has(k))) {
  const id = parseVideoId(shared.get('url') || '') || parseVideoId(shared.get('text') || '');
  if (!id) notice = LINK_ERROR;
  history.replaceState(null, '', id ? `./#v=${id}` : './');
}

async function remember({ videoId, title }) {
  const { recent = [] } = await store.get('recent');
  await store.set({ recent: [{ videoId, title, at: Date.now() }, ...recent.filter((r) => r.videoId !== videoId)].slice(0, 20) });
}

const openDrive = chrome.runtime.sendMessage({ type: 'driveSync' }).catch(() => {}); // once per visit; does nothing before the first sign-in

function mountHome() {
  let gone = false;
  const link = h('input', { id: 'link', type: 'text', inputmode: 'url', autocomplete: 'off', placeholder: 'https://youtu.be/...' });
  const err = h('p', { class: 'status err', role: 'alert' }, notice);
  notice = '';
  const review = h('section', { class: 'card' }), sync = h('div'), recentBox = h('div');
  async function refresh() {
    const [deck, { driveConnected, syncStatus, recent = [] }] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getDeck' }), store.get(['driveConnected', 'syncStatus', 'recent'])]);
    if (gone) return;
    const due = dueItems(deck, today()).length;
    review.replaceChildren(h('h2', {}, `오늘 복습 ${due}개`),
      due ? h('button', { onclick: () => { location.hash = 'review'; } }, '복습 시작') : h('p', { class: 'nuance' }, '오늘은 복습할 표현이 없어요.'));
    sync.replaceChildren(...(driveConnected && syncStatus?.ok === false ? [syncCard(syncStatus.message)] : []));
    recentBox.replaceChildren(...(recent.length ? [h('h3', {}, '최근 영상'), h('ul', { class: 'recent' },
      recent.map((r) => h('li', {}, h('button', { onclick: () => { location.hash = `v=${r.videoId}`; } }, r.title))))] : []));
  }
  function syncCard(message) {
    const text = h('p', { class: 'status err', role: 'status' }, message);
    const btn = h('button', { onclick: async () => {
      btn.disabled = true;
      const res = await syncDrive();
      if (res.ok) refresh(); else { btn.disabled = false; text.textContent = res.error; }
    } }, '동기화');
    return h('section', { class: 'card' }, btn, text);
  }
  root.replaceChildren(
    h('header', { class: 'head' }, h('strong', {}, 'Shadowing'), h('button', { class: 'icon', 'aria-label': '설정', onclick: () => { location.hash = 'settings'; } }, '⚙')),
    h('div', { class: 'body' },
      h('form', { class: 'card', onsubmit: (e) => {
        e.preventDefault();
        const id = parseVideoId(link.value);
        if (id) location.hash = `v=${id}`; else err.textContent = LINK_ERROR;
      } }, h('label', { for: 'link' }, '유튜브 링크'), link, h('button', { class: 'primary' }, '열기'), err),
      sync, review, recentBox));
  refresh();
  openDrive.then(refresh);
  return { destroy() { gone = true; } };
}

function mountReview() {
  let gone = false;
  const body = h('div', { class: 'body' });
  root.replaceChildren(
    h('header', { class: 'head' }, h('button', { class: 'icon', 'aria-label': '첫 화면으로', onclick: () => { location.hash = ''; } }, '←'), h('strong', {}, '복습')), body);
  runReview(body, { isActive: () => !gone });
  return { destroy() { gone = true; } };
}

async function route() {
  screen?.destroy?.(); screen = null;
  const hash = location.hash.slice(1);
  const id = /^v=([\w-]{11})$/.exec(hash)?.[1];
  if (id) {
    const saved = await store.get(['geminiKey', `study:${id}`]);
    if (location.hash.slice(1) !== hash) return; // moved on meanwhile
    if (!saved.geminiKey && !saved[`study:${id}`]) { location.replace('#settings'); return; }
    screen = mountWatch(root, id, { onOpened: remember });
  } else if (hash === 'settings') await mountSettings(root);
  else screen = hash === 'review' ? mountReview() : mountHome();
}
window.addEventListener('hashchange', route);
route();
