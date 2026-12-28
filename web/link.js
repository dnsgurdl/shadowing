// Finds the video ID in a pasted link or in the text YouTube's share button sends.
export function parseVideoId(text) {
  const m = String(text || '').match(/(?:^|[\s/])(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/);
  return m ? m[1] : null;
}
