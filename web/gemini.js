import { planClips, cleanClip, joinClips } from './captions.js';

const URL_ = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const PROMPT = 'Transcribe all English speech in this video clip, from its beginning to its end. Split it into complete, punctuated sentences in order. For each sentence give "start" and "end" as MM:SS, and "en", the exact words spoken. Do not summarize or skip anything.';
const str = { type: 'string' };
const SCHEMA = { type: 'object', properties: { sentences: { type: 'array', items: { type: 'object',
  properties: { start: str, end: str, en: str }, required: ['start', 'end', 'en'] } } }, required: ['sentences'] };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class CaptionError extends Error {
  constructor(status, message = '이 구간 자막을 받지 못했어요.') { super(message); this.status = status; }
}
const httpError = (s) => new CaptionError(s, [400, 401, 403].includes(s) ? 'Gemini 키를 확인하세요 (설정).'
  : s === 429 ? '오늘 무료 사용량을 다 썼거나 요청이 몰렸어요. 잠시 후 다시 받아주세요.' : undefined);

export async function fetchClip({ apiKey, videoId, clip, signal, fetchFn = fetch }) {
  const res = await fetchFn(URL_, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ model: 'gemini-3.5-flash-lite', store: false, input: [
      { type: 'video', uri: `https://www.youtube.com/watch?v=${videoId}`, resolution: 'low',
        processing: { type: 'static', start_offset: `${clip.start}s`, end_offset: `${clip.end}s` } },
      { type: 'text', text: PROMPT }], response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA } }),
  });
  const raw = await res.text();
  if (!res.ok) throw httpError(res.status);
  try {
    const text = JSON.parse(raw).steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).map((c) => c.text || '').join('');
    return cleanClip(JSON.parse(text).sentences, clip);
  } catch { throw new CaptionError(0); } // unreadable, or times that would jump to the wrong place
}

// The free tier allows 250K input tokens a minute and a 5-minute clip is about 27K, so 8 starts a minute.
export function makeGate({ max = 8, windowMs = 60000, now = Date.now, sleep = wait } = {}) {
  let line = Promise.resolve(), starts = [];
  return (signal) => (line = line.then(async () => {
    while (!signal?.aborted) {
      starts = starts.filter((t) => now() - t < windowMs);
      if (starts.length < max) { starts.push(now()); return; }
      await sleep(windowMs - (now() - starts[0]));
    }
  }));
}
const sharedGate = makeGate();

export function createLoader({ videoId, duration, apiKey, store, onChange, fetchFn, gate = sharedGate, sleep = wait, timeoutMs = 60000 }) {
  const stopper = new AbortController();
  const { signal } = stopper;
  const clips = planClips(duration).map((c) => ({ ...c, state: 'loading', error: '' }));
  const data = []; // rows per clip
  const key = (i) => `cap:${videoId}:${i}`;

  async function once(c) {
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    signal.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeoutMs); // one spike request hung for 13 minutes
    try { return await fetchClip({ apiKey, videoId, clip: c, signal: ctl.signal, fetchFn }); }
    finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  async function load(c) {
    for (let n = 1; ; n++) {
      await gate(signal);
      if (signal.aborted) return;
      try {
        const rows = await once(c);
        if (signal.aborted) return;
        data[c.i] = rows; c.state = 'done';
        onChange();
        await store.set({ [key(c.i)]: rows }).catch(() => {}); // no space left: still usable now, fetched again next time
        return;
      } catch (e) {
        if (signal.aborted) return;
        const final = e.status >= 400 && e.status < 500 && e.status !== 429;
        if (final || n === 5) { c.state = 'failed'; c.error = e instanceof CaptionError ? e.message : new CaptionError().message; onChange(); return; }
        await sleep(15000);
      }
    }
  }
  return {
    clips,
    async start() {
      const saved = await store.get(clips.map((c) => key(c.i)));
      if (signal.aborted) return;
      for (const c of clips) if (saved[key(c.i)]) { data[c.i] = saved[key(c.i)]; c.state = 'done'; }
      onChange();
      await Promise.all(clips.filter((c) => c.state !== 'done').map(load));
    },
    async retry(i) {
      if (clips[i].state !== 'failed') return;
      clips[i].state = 'loading'; clips[i].error = ''; onChange();
      await load(clips[i]);
    },
    stop() { stopper.abort(); },
    rows: () => joinClips(clips.map((c) => data[c.i])),
    allDone: () => clips.every((c) => c.state === 'done'),
  };
}
