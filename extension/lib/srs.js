import { addDays } from './dates.js';

export const INTERVALS = [1, 3, 7, 14, 30];

export function applyResult(item, passed, todayStr) {
  const stage = passed ? Math.min((item.stage || 0) + 1, INTERVALS.length - 1) : 0;
  return { ...item, stage, due: addDays(todayStr, INTERVALS[stage]), updatedAt: Date.now() };
}
