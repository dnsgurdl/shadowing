const KINDS = ['expression', 'structure'];
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
// dedupe key: "get behind ___" and "get behind" are the same item
const itemKey = (s) => norm(String(s || '').replace(/_+|[^\w\s']/g, ' '));
const STOP = new Set(['the', 'and', 'you', 'your', 'someone', 'something', 'one', 'are', 'was', 'were', 'for', 'with']);
const words = (s) => String(s || '').toLowerCase().match(/[a-z']+/g) || [];
// shortcut: 4-letter stem match, so irregular forms (make/made) can be dropped; add a lemma list if that bites.
export function itemInSentence({ text, sentence }) {
  const keys = words(text).filter((w) => w.length >= 3 && !STOP.has(w));
  if (!keys.length || !sentence) return true;
  const said = words(sentence);
  return keys.some((k) => said.some((w) => w.slice(0, 4) === k.slice(0, 4)));
}

export function chunkCues(cues, size = 150) {
  const out = [];
  for (let i = 0; i < cues.length; i += size) out.push(cues.slice(i, i + size));
  return out;
}

export const STUDY_SCHEMA = {
  type: 'object',
  properties: {
    sentences: { type: 'array', items: { type: 'object', properties: {
      start: { type: 'number' }, end: { type: 'number' }, en: { type: 'string' }, ko: { type: 'string' },
    }, required: ['start', 'end', 'en', 'ko'], additionalProperties: false } },
    items: { type: 'array', items: { type: 'object', properties: {
      kind: { type: 'string', enum: KINDS }, text: { type: 'string' }, meaning: { type: 'string' },
      nuance: { type: 'string' }, sentence: { type: 'string' }, start: { type: 'number' },
    }, required: ['kind', 'text', 'meaning', 'nuance', 'sentence', 'start'], additionalProperties: false } },
  },
  required: ['sentences', 'items'],
  additionalProperties: false,
};

export function buildStudyPrompt(cues, { title = '' } = {}) {
  const lines = cues.map((c) => `[${c.start.toFixed(1)}-${c.end.toFixed(1)}] ${c.text}`).join('\n');
  return `You help a Korean intermediate English learner study a YouTube video${title ? ` titled "${title}"` : ''}.
Below are caption cues as [start-end seconds] text. Cues are fragments of speech.

Tasks:
1. "sentences": merge the cues into complete, punctuated English sentences, in order. Each sentence's start = start of its first cue, end = end of its last cue. Fix obvious auto-caption errors and punctuation only; do not paraphrase. Translate each into natural spoken Korean ("ko").
2. "items": pick what is worth learning for active use:
   - kind "expression": idioms, phrasal verbs, collocations, natural chunks (e.g. "push back", "on the fence"). Use the base form.
   - kind "structure": reusable sentence frames with ___ for slots (e.g. "I was wondering if ___", "It's not that ___, it's just that ___").
     The frame must be a complete, grammatical pattern a learner can reuse as-is, never a cut-off fragment of speech. If the spoken sentence is broken or trails off, turn it into the clean frame it implies (e.g. "Knowing that I was going to like it, and I did" -> "I knew I'd ___, and I did"), but keep "sentence" as spoken.
   The examples above only show the format: never output an example unless those exact words are spoken in these captions. Every item must come from the words actually spoken in its "sentence".
   Skip trivial words. For each: "meaning" (Korean), "nuance" (Korean: when/how natives use it, register). Write meaning and nuance in Korean only, never English sentences., "sentence" (the exact merged sentence it came from), "start" (that sentence's start).
   Aim for roughly 1 item per 2-3 sentences; quality over quantity.

Captions:
${lines}`;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string';

export function parseStudyResult(obj) {
  if (!obj || !Array.isArray(obj.sentences) || !Array.isArray(obj.items)) throw new Error('AI 응답 형식이 잘못됐어요.');
  for (const s of obj.sentences) {
    if (!isNum(s?.start) || !isNum(s?.end) || !isStr(s?.en) || !isStr(s?.ko)) throw new Error('AI 응답의 문장 형식이 잘못됐어요.');
  }
  for (const i of obj.items) {
    if (!KINDS.includes(i?.kind) || !isStr(i.text) || !i.text.trim()) throw new Error('AI 응답의 표현 형식이 잘못됐어요.');
  }
  return {
    sentences: obj.sentences.map(({ start, end, en, ko }) => ({ start, end, en, ko })),
    items: obj.items.map(({ kind, text, meaning = '', nuance = '', sentence = '', start = 0 }) => ({ kind, text, meaning, nuance, sentence, start })).filter(itemInSentence),
  };
}

export function mergeChunkResults(results) {
  const sentences = results.flatMap((r) => r.sentences).sort((a, b) => a.start - b.start);
  const seen = new Set();
  const items = [];
  for (const it of results.flatMap((r) => r.items)) {
    const key = `${it.kind}|${itemKey(it.text)}`;
    if (!seen.has(key)) { seen.add(key); items.push(it); }
  }
  return { sentences, items: items.sort((a, b) => a.start - b.start) };
}

// Finished chunk results saved from an interrupted run, reusable only if chunking is unchanged.
export function resumeResults(partial, total) {
  return partial?.total === total && Array.isArray(partial.results) ? partial.results : [];
}

// shortcut: output ≈ English sentences + Korean translation + items ≈ 2.5x the caption text; tune after measuring real replies.
export const estimateChunkChars = (cues) => Math.round(2.5 * cues.reduce((n, c) => n + (c.text || '').length, 0) + 400);

// In-flight chunk: capped at 95% so an under-estimate never looks finished.
export const chunkFraction = (received, expected) => Math.min(received / expected, 0.95);

// fractions: 1 per finished chunk, chunkFraction() for in-flight ones.
export const studyPercent = (fractions, total) => (total ? Math.floor((100 * fractions.reduce((n, f) => n + Math.min(f, 1), 0)) / total) : 0);
