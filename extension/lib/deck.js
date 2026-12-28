import { addDays } from './dates.js';

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const live = (deck) => (deck?.items || []).filter((i) => !i.deleted);

export function createItem({ kind, text, meaning = '', nuance = '', source = null }, todayStr) {
  const now = Date.now();
  return { id: crypto.randomUUID(), kind, text, meaning, nuance, source, stage: 0,
    due: addDays(todayStr, 1), attempts: [], createdAt: now, updatedAt: now };
}

export function findItem(deck, kind, text) {
  return live(deck).find((i) => i.kind === kind && norm(i.text) === norm(text)) || null;
}

export function addItem(deck, item) {
  if (findItem(deck, item.kind, item.text)) return deck;
  return { ...deck, items: [...(deck.items || []), item] };
}

export function removeItem(deck, id) {
  return { ...deck, items: deck.items.map((i) => (i.id === id ? { ...i, deleted: true, updatedAt: Date.now() } : i)) };
}

export function replaceItem(deck, item) {
  return { ...deck, items: deck.items.map((i) => (i.id === item.id ? item : i)) };
}

export function recordAttempt(item, attempt) {
  return { ...item, attempts: [...(item.attempts || []), attempt].slice(-5), updatedAt: Date.now() };
}

export function dueItems(deck, todayStr) {
  return live(deck).filter((i) => i.due <= todayStr).sort((a, b) => a.due.localeCompare(b.due));
}

export function mergeDecks(a, b) {
  const byId = new Map();
  for (const it of [...(a?.items || []), ...(b?.items || [])]) {
    const cur = byId.get(it.id);
    if (!cur || (it.updatedAt || 0) > (cur.updatedAt || 0)) byId.set(it.id, it);
  }
  return { version: 1, items: [...byId.values()] };
}
