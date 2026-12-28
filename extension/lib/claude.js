// Raw fetch, not the SDK: the extension has no build step to bundle @anthropic-ai/sdk.
export const MODEL = 'claude-haiku-5-5';

export class AIError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Streams so bytes keep arriving: Chrome kills the service worker when a fetch response takes >30s.
export async function callClaude({ apiKey, model = MODEL, prompt, schema, effort = 'low', onText, fetchFn = fetch }) {
  const res = await fetchFn('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true', // request comes from a chrome-extension:// origin
    },
    body: JSON.stringify({
      model, max_tokens: 32000, stream: true,
      output_config: { effort, format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new AIError(res.status, body?.error?.message || `HTTP ${res.status}`);
  }
  const { text, stopReason } = await readStream(res.body, onText);
  if (stopReason === 'max_tokens') throw new AIError(0, 'AI 응답이 너무 길어서 잘렸어요.');
  if (stopReason === 'refusal') throw new AIError(0, 'AI가 이 내용의 분석을 거절했어요.');
  if (!text) throw new AIError(0, 'AI 응답이 비어 있어요.');
  try { return JSON.parse(text); } catch { throw new AIError(0, 'AI 응답 형식이 잘못됐어요.'); }
}

async function readStream(stream, onText) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', text = '', stopReason = null;
  const take = (line) => {
    if (!line.startsWith('data:')) return;
    const ev = JSON.parse(line.slice(5));
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { text += ev.delta.text; onText?.(text.length); }
    else if (ev.type === 'message_delta') stopReason = ev.delta?.stop_reason ?? stopReason;
    else if (ev.type === 'error') throw new AIError(ev.error?.type === 'overloaded_error' ? 529 : 500, ev.error?.message || 'AI 요청 실패');
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    lines.forEach(take);
  }
  take(buf);
  return { text, stopReason };
}

export function aiErrorMessage(err) {
  const s = err?.status;
  if (s === 401 || s === 403) return 'Claude API 키를 확인하세요 (설정 페이지).';
  if (s === 402) return 'Claude API 크레딧이 부족해요. Claude Console에서 충전하세요.';
  if (s === 429) return '요청이 몰렸어요. 잠시 후 다시 누르면 이어서 분석해요.';
  if (s === 500 || s === 529) return 'Claude 서버가 붐벼요. 잠시 후 다시 누르면 이어서 분석해요.';
  if (s === 400) return `AI 요청 오류: ${err.message}`;
  if (s) return `AI 요청 실패: ${s}`;
  return `AI 요청 실패: ${err?.message || '네트워크 오류'}`;
}

// 429/500/529 are temporary; a few tries with backoff (2s, 4s) before giving up.
export async function withRetry(fn, { tries = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= tries || ![429, 500, 529].includes(e.status)) throw e;
      await sleep(2000 * 2 ** (i - 1));
    }
  }
}
