import { exSummary } from '../sim/examiner.js';

export const COUNTER_ZERO = { n: 0, good: 0, minor: 0, serious: 0, failed: false, mood: 'happy' };

export function counterMood(verdict, minor, serious) {
  if (verdict === 'fail') return 'sad';
  if (verdict === 'border') return 'worried';
  return minor + serious > 0 ? 'ok' : 'happy';
}

export function counterState(faults, prev = COUNTER_ZERO) {
  if (faults.length === prev.n) return prev;
  const base = faults.length > prev.n ? prev : COUNTER_ZERO;
  const next = { ...base, n: faults.length };
  for (const f of faults.slice(base.n)) {
    if (f.sev >= 2) next.serious++;
    else if (f.sev === 1) next.minor++;
    else next.good++;
  }
  const verdict = exSummary().verdict;
  next.failed = verdict === 'fail';
  next.mood = counterMood(verdict, next.minor, next.serious);
  return next;
}

export function counterRise(prev, next) {
  if (next.n < prev.n) return [];
  return ['good', 'minor', 'serious'].filter((slot) => next[slot] > prev[slot]);
}
