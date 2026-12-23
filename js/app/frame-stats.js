const SLOW_MS = 50;
const FREEZE_MS = 200;
const round1 = (x) => Math.round(x * 10) / 10;

export function frameStats(gaps) {
  const f = gaps.slice().sort((a, b) => a - b);
  const median = f[Math.floor(f.length / 2)];
  const over = (ms) => f.filter((gap) => gap > ms).length;
  const some = f.length > 0;
  return {
    frames: f.length,
    frame_ms: some ? round1(median) : null,
    fps: some ? round1(1000 / median) : null,
    slow_frames_pct: some ? round1((over(SLOW_MS) / f.length) * 100) : null,
    freezes: over(FREEZE_MS),
    longest_frame_ms: some ? Math.round(f[f.length - 1]) : null,
  };
}
