import { dueItems } from './deck.js';
import { INTERVALS } from './srs.js';

const mmss = (s) => { const t = Math.max(0, Math.floor(s)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

export function filterForExport(deck, { scope, videoId, todayStr }) {
  if (scope === 'due') return dueItems(deck, todayStr);
  const live = (deck?.items || []).filter((i) => !i.deleted);
  return scope === 'video' ? live.filter((i) => i.source?.videoId === videoId) : live;
}

export const isValidDeck = (d) => !!d && d.version === 1 && Array.isArray(d.items);

const HEADER = `> Claude에게: 아래 표현과 문장 틀로 나를 연습시켜줘.
> 1) 하나씩 한국어 상황을 주고 내가 영어로 말하거나 쓰게 해줘. 틀리면 고쳐주고 원어민 버전을 알려줘.
> 2) 다 끝나면 이 표현들을 섞어서 영어로 짧은 대화를 하자.
> 음성 모드에서도 같은 방식으로 진행해줘.
> ✅ 표시는 내가 고른 표현이야. 이것부터 연습시켜줘.`;

function itemMd(i) {
  const lines = [`### ${i.id ? '✅ ' : ''}${i.text}`, `- 뜻: ${i.meaning || '-'}`];
  if (i.nuance) lines.push(`- 뉘앙스: ${i.nuance}`);
  if (i.source?.sentence) {
    const t = Math.floor(i.source.start || 0);
    lines.push(`- 영상 문장: "${i.source.sentence}" ([${mmss(t)}](https://www.youtube.com/watch?v=${i.source.videoId}&t=${t}s))`);
  }
  if (i.due) lines.push(`- 복습 단계: ${(i.stage || 0) + 1}/${INTERVALS.length} · 다음 복습 ${i.due}`);
  for (const a of [...(i.attempts || [])].reverse()) lines.push(`- 내가 쓴 문장: "${a.answer}" → "${a.corrected}" (${a.correct ? '✔' : '✘'})`);
  return lines.join('\n');
}

export function deckToMarkdown(items, { title, todayStr }) {
  const parts = [`# English study — ${title} (${todayStr})`, HEADER];
  for (const [kind, heading] of [['structure', 'Structures'], ['expression', 'Expressions']]) {
    const group = items.filter((i) => i.kind === kind);
    if (group.length) parts.push(`## ${heading}`, ...group.map(itemMd));
  }
  return parts.join('\n\n') + '\n';
}
