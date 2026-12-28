// Caption rows and the expression list, shared by the extension panel and the web app.
import { h, fmtTime } from './dom.js';
import { findItem } from '../lib/deck.js';

export const transcriptRow = (r, i, { active, loop, times, seek, startLoop }) => h('li', {
  class: active ? 'row on' : 'row', 'data-i': i,
},
  h('button', { class: 'time', onclick: () => seek(r.start) }, fmtTime(r.start)),
  h('div', { class: 'txt', onclick: () => seek(r.start) }, h('p', { class: 'en' }, r.en), r.ko && h('p', { class: 'ko' }, r.ko)),
  active && h('button', { class: 'loop', onclick: () => startLoop(i), 'aria-label': `이 문장 ${times}번 반복` },
    loop ? `🔁 ${loop.left}` : `🔁 x${times}`));

export const itemGroups = (study, deck, { seek, save }) => [['structure', '문장 틀', 'S'], ['expression', '표현', 'E']].map(([kind, label, tag]) => {
  const items = study.items.filter((i) => i.kind === kind);
  if (!items.length) return null;
  return h('section', {}, h('h3', {}, label), h('ul', { class: 'items' }, items.map((it) => {
    const saved = !!findItem(deck, it.kind, it.text);
    return h('li', { class: 'item' },
      h('div', {},
        h('p', { class: 'itext' }, h('span', { class: `tag ${kind}` }, tag), it.text),
        h('p', { class: 'mean' }, it.meaning),
        it.nuance && h('p', { class: 'nuance' }, it.nuance),
        h('button', { class: 'src', onclick: () => seek(it.start) }, `${fmtTime(it.start)} · ${it.sentence}`)),
      h('button', { class: saved ? 'save done' : 'save', disabled: saved, 'aria-label': saved ? '저장됨' : '덱에 저장', onclick: () => save(it) }, saved ? '✓' : '+'));
  })));
});
