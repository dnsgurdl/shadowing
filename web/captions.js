export const CLIP = 300, OVERLAP = 10;

export function planClips(duration) {
  const len = Math.floor(duration), out = [];
  for (let i = 0; i === 0 || i * CLIP + OVERLAP < len; i++) out.push({ i, start: i * CLIP, end: Math.min((i + 1) * CLIP + OVERLAP, len) });
  return out;
}

export function parseTime(s) {
  const m = /^(?:(\d+):)?(\d+):(\d{1,2})$/.exec(String(s ?? '').trim());
  return m ? (Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3]) : null;
}

// Indexes of the longest run of starts that never goes backwards. A plain "must go forward" check
// would reject every row after a single jump ahead.
function trusted(starts, clip) {
  const best = [];
  starts.forEach((t, i) => {
    if (t == null || t < clip.start || t > clip.end) return;
    let prev = null;
    for (const b of best) if (starts[b.i] <= t && (!prev || b.len > prev.len)) prev = b;
    best.push({ i, len: (prev?.len || 0) + 1, prev });
  });
  const keep = new Set();
  for (let b = best.reduce((a, x) => (!a || x.len > a.len ? x : a), null); b; b = b.prev) keep.add(b.i);
  return keep;
}

export function cleanClip(sentences, clip) {
  const list = sentences.filter((s) => s?.en?.trim());
  const starts = list.map((s) => parseTime(s.start));
  const keep = trusted(starts, clip);
  if (keep.size * 2 < list.length) throw new Error('자막 시간이 맞지 않아요.');
  for (let i = 0; i < list.length; i++) {
    if (keep.has(i)) continue;
    let j = i; while (j < list.length && !keep.has(j)) j++;
    const from = i ? starts[i - 1] : clip.start, to = j < list.length ? starts[j] : clip.end;
    for (let k = i; k < j; k++) starts[k] = from + ((to - from) * (k - i + 1)) / (j - i + 1);
    i = j;
  }
  return list.map((s, i) => {
    const start = starts[i], next = starts[i + 1] ?? clip.end;
    const end = keep.has(i) ? parseTime(s.end) : null;
    return { start, end: Math.max(start + 1, Math.min(end ?? start + 5, next)), en: s.en.trim() };
  });
}

const words = (s) => s.toLowerCase().replace(/[^\w\s']/g, '').split(/\s+/).filter(Boolean).slice(0, 4).join(' ');

// clips[i] = rows of clip i, or undefined while it is missing.
export function joinClips(clips) {
  let out = [];
  clips.forEach((rows, i) => {
    if (!rows) return;
    if (!clips[i - 1]) { out.push(...rows); return; }
    const edge = i * CLIP;
    for (let b = 0; b < rows.length; b++) {
      const a = out.findIndex((r) => r.start >= edge - 3 && Math.abs(r.start - rows[b].start) <= 3 && words(r.en) === words(rows[b].en));
      if (a >= 0) { out = [...out.slice(0, a), ...rows.slice(b)]; return; }
    }
    const mid = edge + OVERLAP / 2;
    out = [...out.filter((r) => r.start < mid), ...rows.filter((r) => r.start >= mid)];
  });
  return out;
}
