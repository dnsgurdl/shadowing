import { h } from '../extension/panel/dom.js';
import { transcriptRow, itemGroups } from '../extension/panel/lists.js';
import { createItem, addItem, dueItems } from '../extension/lib/deck.js';
import { today } from '../extension/lib/dates.js';
import { runReview } from '../extension/drill/drill.js';
import { createPlayer, createLoop } from './player.js';
import { createLoader } from './gemini.js';
import { store } from './store.js';

const LOOP_TIMES = 3;
const PLAYER_ERRORS = { 2: '영상을 찾을 수 없거나 비공개예요.', 100: '영상을 찾을 수 없거나 비공개예요.',
  101: '이 영상은 유튜브 밖에서 재생할 수 없어요.', 150: '이 영상은 유튜브 밖에서 재생할 수 없어요.' };
const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: e.message }));
const running = new Map(); // videoId -> study in progress, so leaving and coming back does not pay twice

export function mountWatch(root, videoId, { onOpened = () => {} } = {}) {
  const st = { tab: 'transcript', rows: [], study: null, deck: { version: 1, items: [] }, active: -1, loop: null, busy: false };
  let player = null, loader = null, els = [], destroyed = false, title = '';

  const titleEl = h('strong', {}, '');
  const slot = h('div');
  const tabsEl = h('nav', { class: 'tabs', role: 'tablist' });
  const statusEl = h('p', { class: 'status', role: 'status' });
  const barEl = h('progress', { class: 'bar', max: 100, value: 0, 'aria-label': '분석 진행률' });
  barEl.hidden = true;
  const body = h('div', { class: 'body' });
  root.replaceChildren(
    h('div', { class: 'video' }, slot),
    h('header', { class: 'head' }, h('button', { class: 'icon', 'aria-label': '첫 화면으로', onclick: () => { location.hash = ''; } }, '←'), titleEl),
    tabsEl, statusEl, barEl, body);

  function setStatus(text, isErr = false) { statusEl.textContent = text; statusEl.classList.toggle('err', isErr); }

  function renderTabs() {
    const due = dueItems(st.deck, today()).length;
    const tabs = [['transcript', '자막'], ['items', `표현${st.study ? ` ${st.study.items.length}` : ''}`], ['review', `복습 ${due}`]];
    tabsEl.replaceChildren(...tabs.map(([k, label]) => h('button', {
      role: 'tab', 'aria-selected': String(st.tab === k), class: st.tab === k ? 'on' : '',
      onclick: () => { if (st.tab === k) return; st.tab = k; render(true); },
    }, label)));
  }
  function render(tabChanged = false) {
    renderTabs();
    if (st.tab === 'transcript') renderTranscript();
    else if (st.tab === 'items') renderItems();
    else if (tabChanged) runReview(body, { onChange: reloadDeck, isActive: () => st.tab === 'review' && !destroyed }); // never restart a drill mid-answer
  }

  const rowEl = (i) => transcriptRow(st.rows[i], i, { active: i === st.active, loop: st.loop, times: LOOP_TIMES, seek, startLoop });
  const gapEl = (c) => h('li', { class: 'gap' }, c.state === 'loading' ? '자막 받는 중…'
    : [h('p', { class: 'status err' }, c.error), h('button', { onclick: () => loader.retry(c.i) }, '이 구간 다시 받기')]);

  function renderTranscript() {
    const ready = !!loader?.allDone() && st.rows.length > 0;
    const tools = h('div', { class: 'tools' },
      !st.study && h('button', { class: 'primary', disabled: !ready || st.busy, onclick: () => study() }, st.busy ? '분석 중…' : '이 영상 공부하기'),
      st.study && h('button', { disabled: !ready || st.busy, onclick: reStudy }, st.busy ? '분석 중…' : '다시 분석'),
      h('button', { onclick: toggleSpeed, 'aria-label': '재생 속도' }, player?.playbackRate < 1 ? '0.75x' : '1x'));
    const gaps = st.study ? [] : (loader?.clips || []).filter((c) => c.state !== 'done');
    els = st.rows.map((_, i) => rowEl(i));
    const all = [];
    els.forEach((el, i) => {
      while (gaps.length && gaps[0].start <= st.rows[i].start) all.push(gapEl(gaps.shift()));
      all.push(el);
    });
    all.push(...gaps.map(gapEl));
    const top = body.scrollTop;
    body.replaceChildren(tools, h('ol', { class: 'rows' }, all));
    body.scrollTop = top;
  }
  function redrawRow(i) {
    if (!els[i] || st.tab !== 'transcript') return;
    const el = rowEl(i);
    els[i].replaceWith(el); els[i] = el;
  }

  function renderItems() {
    if (!st.study) { body.replaceChildren(h('p', { class: 'empty' }, '먼저 자막 탭에서 "이 영상 공부하기"를 눌러주세요.')); return; }
    body.replaceChildren(...itemGroups(st.study, st.deck, { seek, save }).filter(Boolean));
  }

  async function reloadDeck() {
    const d = await send({ type: 'getDeck' });
    if (Array.isArray(d?.items)) st.deck = d;
    if (!destroyed) renderTabs();
  }
  async function save(it) {
    const item = createItem({ kind: it.kind, text: it.text, meaning: it.meaning, nuance: it.nuance,
      source: { videoId, title, sentence: it.sentence, start: it.start } }, today());
    st.deck = addItem(st.deck, item);
    render();
    const res = await send({ type: 'saveDeck', deck: st.deck });
    if (destroyed) return;
    if (res?.ok === false) setStatus(res.error, true);
    else if (res?.deck) { st.deck = res.deck; render(); }
  }

  function reStudy() {
    if (confirm('새 기준으로 다시 분석할까요? (약 $0.03, 고른 표현과 복습 기록은 그대로)')) study(true);
  }
  function study(fresh = false) {
    const cues = loader.rows().map((r) => ({ start: r.start, end: r.end, text: r.en }));
    running.set(videoId, send({ type: 'study', videoId, title, cues, fresh }).finally(() => running.delete(videoId)));
    return followStudy();
  }
  async function followStudy() {
    st.busy = true; setStatus('분석 준비 중…'); render();
    const res = await running.get(videoId);
    if (destroyed) return;
    st.busy = false; barEl.hidden = true;
    if (!res?.ok) { setStatus(res?.error || 'AI 요청 실패', true); render(); return; }
    setStatus(''); setStudy(res.data);
  }
  function setStudy(data) { stopLoop(); st.study = data; st.rows = data.sentences; st.active = -1; render(); }
  const onMessage = (m) => {
    if (m.type !== 'studyProgress' || m.videoId !== videoId) return;
    barEl.hidden = false; barEl.value = m.percent;
    setStatus(`분석 중 ${m.percent}% (${m.done}/${m.total} 구간 완료)`);
  };

  function stopLoop() { st.loop?.stop(); st.loop = null; }
  function seek(t) {
    if (!player) return;
    stopLoop(); redrawRow(st.active);
    player.currentTime = t; player.play();
  }
  function toggleSpeed() {
    if (!player) return;
    player.playbackRate = player.playbackRate < 1 ? 1 : 0.75;
    setTimeout(() => { if (!destroyed && st.tab === 'transcript') renderTranscript(); }, 200); // the player reports the new speed a moment later
  }
  function startLoop(i) {
    if (!player) return;
    stopLoop();
    st.loop = createLoop(player, st.rows[i], { times: LOOP_TIMES, onChange: () => { if (!st.loop.left) st.loop = null; redrawRow(st.active); } });
    redrawRow(i);
  }
  function onTime() {
    if (destroyed || !player) return;
    if (st.loop) { st.loop.tick(); return; }
    const t = player.currentTime;
    let i = -1;
    for (let k = 0; k < st.rows.length && st.rows[k].start <= t; k++) i = k;
    if (i === st.active) return;
    const old = st.active; st.active = i;
    redrawRow(old); redrawRow(i);
    if (st.tab === 'transcript') els[i]?.scrollIntoView({ block: 'nearest' });
  }

  async function startCaptions(duration) {
    const { geminiKey } = await store.get('geminiKey');
    if (destroyed) return;
    loader = createLoader({ videoId, duration, apiKey: geminiKey, store, onChange() {
      if (st.study) { if (st.tab === 'transcript') renderTranscript(); return; } // keep analysed rows; just enable 다시 분석
      const now = st.rows[st.active]?.start;
      st.rows = loader.rows();
      if (!st.loop) st.active = st.rows.findIndex((r) => r.start === now);
      else st.active = Math.max(0, st.rows.findIndex((r) => r.start === now));
      if (!st.busy) setStatus(loader.allDone() ? (st.rows.length ? '' : '이 영상에서 영어 말소리를 찾지 못했어요.') : '자막을 다 받으면 공부할 수 있어요.');
      if (st.tab === 'transcript') renderTranscript();
    } });
    loader.start().catch((e) => { if (!destroyed) setStatus(`자막을 불러오지 못했어요: ${e.message}`, true); });
  }

  chrome.runtime.onMessage.addListener(onMessage);
  render();
  (async () => {
    await reloadDeck();
    const cached = await send({ type: 'getStudy', videoId });
    if (destroyed) return;
    if (cached?.sentences) setStudy(cached); else setStatus('영상을 재생하면 자막을 받아와요.');
    if (running.has(videoId)) followStudy();
    try {
      const p = await createPlayer(slot, videoId, { onTime, onDuration: startCaptions,
        onError: (code) => { if (!destroyed) setStatus(PLAYER_ERRORS[code] || '영상을 재생하지 못했어요. 새로고침해 주세요.', true); } });
      if (destroyed) { p.destroy(); return; }
      player = p; title = p.title || cached?.title || ''; titleEl.textContent = title;
      onOpened({ videoId, title: title || videoId });
    } catch (e) { if (!destroyed) setStatus(e.message, true); }
  })();

  return { destroy() {
    destroyed = true; stopLoop(); loader?.stop(); player?.destroy();
    chrome.runtime.onMessage.removeListener(onMessage);
  } };
}
