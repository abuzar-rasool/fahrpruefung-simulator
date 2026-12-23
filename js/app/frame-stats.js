const SLOW_MS = 50;
const FREEZE_MS = 200;
const round1 = (x) => Math.round(x * 10) / 10;

export function frameStats(gaps) {
  const n = gaps.length;
  let time = 0;
  let slow = 0;
  let freezes = 0;
  let longest = 0;
  for (const gap of gaps) {
    time += gap;
    if (gap > SLOW_MS) slow++;
    if (gap > FREEZE_MS) freezes++;
    longest = Math.max(longest, gap);
  }
  return {
    fps: time ? round1((1000 * n) / time) : null,
    slow_frames_pct: n ? round1((100 * slow) / n) : null,
    freezes,
    longest_freeze_ms: freezes ? Math.round(longest) : null,
  };
}
