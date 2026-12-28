const isEn = (t) => /^en\b/i.test(t.languageCode || '');

export function pickEnglishTrack(tracks) {
  if (!Array.isArray(tracks)) return null;
  return tracks.find((t) => isEn(t) && t.kind !== 'asr') || tracks.find((t) => isEn(t) && t.kind === 'asr') || null;
}

export function parseJson3(json) {
  const cues = [];
  for (const ev of json?.events || []) {
    if (!ev.segs) continue;
    const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s*\n\s*/g, ' ').trim();
    if (!text) continue;
    const start = ev.tStartMs / 1000;
    cues.push({ start, end: (ev.tStartMs + (ev.dDurationMs || 0)) / 1000, text });
  }
  return cues;
}
