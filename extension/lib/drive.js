const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'english-master';
const FILE = 'english-master-deck.json';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const findFolderQuery = () => `name='${FOLDER}' and mimeType='${FOLDER_MIME}' and trashed=false`;
export const findFileQuery = (folderId) => `name='${FILE}' and '${folderId}' in parents and trashed=false`;

async function call(token, url, opts = {}, fetchFn = fetch) {
  const res = await fetchFn(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new DriveError(res.status, `Drive 오류 ${res.status}`);
  return res;
}

async function findOne(token, q, fetchFn) {
  const res = await call(token, `${API}?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`, {}, fetchFn);
  return (await res.json()).files?.[0]?.id || null;
}

async function create(token, meta, fetchFn) {
  const res = await call(token, `${API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) }, fetchFn);
  return (await res.json()).id;
}

export async function ensureFile(token, fetchFn = fetch) {
  const folderId = await findOne(token, findFolderQuery(), fetchFn) || await create(token, { name: FOLDER, mimeType: FOLDER_MIME }, fetchFn);
  let fileId = await findOne(token, findFileQuery(folderId), fetchFn);
  if (!fileId) {
    fileId = await create(token, { name: FILE, parents: [folderId], mimeType: 'application/json' }, fetchFn);
    await writeDeck(token, fileId, { version: 1, items: [] }, fetchFn);
  }
  return fileId;
}

// Looks only, never creates: the web app asks before making a new deck.
export async function findDeck(token, fetchFn = fetch) {
  const folderId = await findOne(token, findFolderQuery(), fetchFn);
  return folderId && findOne(token, findFileQuery(folderId), fetchFn);
}

export async function readDeck(token, fileId, fetchFn = fetch) {
  const res = await call(token, `${API}/${fileId}?alt=media`, {}, fetchFn);
  const deck = await res.json().catch(() => null);
  return deck && Array.isArray(deck.items) ? deck : { version: 1, items: [] };
}

export async function writeDeck(token, fileId, deck, fetchFn = fetch) {
  await call(token, `${UPLOAD}/${fileId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(deck) }, fetchFn);
}
