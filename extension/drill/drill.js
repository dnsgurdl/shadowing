import { h } from '../panel/dom.js';
import { dueItems } from '../lib/deck.js';
import { today } from '../lib/dates.js';

const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: `확장 프로그램 오류: ${e.message}` }));

// Runs today's due items one by one. onChange() is called after each graded drill.
export async function runReview(container, { onChange, isActive = () => true } = {}) {
  container.replaceChildren(h('p', { class: 'empty' }, '불러오는 중…'));
  const deck = await send({ type: 'getDeck' });
  if (!isActive()) return; // user left the review tab while loading
  const due = dueItems(deck?.items ? deck : { items: [] }, today());
  if (!due.length) {
    container.replaceChildren(h('p', { class: 'empty' }, '오늘 복습 끝! 영상에서 표현을 더 저장해 보세요.'));
    return;
  }
  const box = h('div');
  container.replaceChildren(h('p', { class: 'count' }, `오늘 복습 ${due.length}개`), box);
  mountDrill(box, due[0], { onDone: () => isActive() && runReview(container, { onChange, isActive }), onGraded: onChange });
}

export function mountDrill(container, item, { onDone, onGraded } = {}) {
  const st = { mode: 'situation', situation: '', loading: true, error: '', result: null };
  const answer = h('textarea', { 'aria-label': '내 문장', placeholder: '영어 문장을 써보세요', rows: 3 });
  answer.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) check(); });

  async function loadSituation() {
    st.loading = true; st.error = ''; render();
    const res = await send({ type: 'drillPrompt', item });
    st.loading = false;
    if (res?.ok) st.situation = res.situation; else { st.error = res?.error || 'AI 요청 실패'; st.mode = 'free'; }
    render();
  }

  async function check() {
    if (st.loading || st.result) return; // one grade per drill
    const text = answer.value.trim();
    if (!text) { answer.focus(); return; }
    st.loading = true; st.error = ''; render();
    const res = await send({ type: 'drillCheck', item, mode: st.mode, situation: st.situation, answer: text });
    if (!res?.ok) { st.loading = false; st.error = res?.error || 'AI 요청 실패'; render(); return; }
    const attempt = { date: today(), mode: st.mode, prompt: st.mode === 'situation' ? st.situation : '', answer: text,
      correct: res.passed, corrected: res.check.corrected, native: res.check.native };
    await send({ type: 'drillResult', itemId: item.id, passed: res.passed, attempt });
    st.loading = false; st.result = { ...res.check, passed: res.passed };
    render(); onGraded?.();
  }

  function render() {
    const head = h('div', { class: 'dhead' },
      h('p', { class: 'itext' }, h('span', { class: `tag ${item.kind}` }, item.kind === 'structure' ? 'S' : 'E'), item.text),
      h('p', { class: 'mean' }, item.meaning));
    const prompt = st.mode === 'situation'
      ? h('p', { class: 'situation' }, st.loading && !st.situation ? '상황 만드는 중…' : st.situation)
      : h('p', { class: 'situation' }, '이 표현으로 자유롭게 문장을 만들어보세요.');
    const err = st.error && h('p', { class: 'status err', role: 'alert' }, st.error);

    if (st.result) {
      const r = st.result;
      container.replaceChildren(h('div', { class: 'drill' }, head, prompt,
        h('p', { class: r.passed ? 'verdict ok' : 'verdict bad' }, r.passed ? '✔ 좋아요!' : (r.usedItem ? '✘ 다시 볼게요' : '✘ 표현을 써서 만들어야 해요')),
        h('p', { class: 'mine' }, `내 문장: ${answer.value.trim()}`),
        r.errors.length > 0 && h('ul', { class: 'errors' }, r.errors.map((e) => h('li', {}, e))),
        h('p', {}, h('b', {}, '고친 문장 '), r.corrected),
        h('p', {}, h('b', {}, '원어민이라면 '), r.native),
        h('p', { class: 'aloud' }, '🔊 소리 내서 읽어보세요: ', h('b', {}, r.corrected)),
        h('button', { class: 'primary', onclick: () => onDone?.() }, '다음')));
      return;
    }
    container.replaceChildren(h('div', { class: 'drill' }, head, prompt, err, answer,
      h('div', { class: 'tools' },
        h('button', { class: 'primary', disabled: st.loading, onclick: check }, st.loading && st.situation ? '채점 중…' : '확인'),
        h('button', { disabled: st.loading, onclick: () => {
          st.mode = st.mode === 'situation' ? 'free' : 'situation';
          if (st.mode === 'situation' && !st.situation) loadSituation(); else render();
        } }, st.mode === 'situation' ? '자유 작문으로' : '상황 영작으로'))));
  }

  render();
  loadSituation();
}
