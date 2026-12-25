import { DT, SIM } from './state.js';

const LIKE = 0.003;
const DRIFT = { keeps: 0.95, most: 0.004 };
const EDGE = 1e-9;

export function pictureClock() {
  let drift = 0;
  return (seconds) => {
    const whole = Math.max(1, Math.round(seconds / DT)) * DT;
    const off = seconds - whole;
    drift = drift * DRIFT.keeps + off;
    return Math.abs(off) < LIKE && Math.abs(drift) < DRIFT.most ? whole : seconds;
  };
}

export function runSteps(seconds, most, step) {
  SIM.acc += seconds;
  let n = 0;
  while (SIM.acc >= DT - EDGE && n < most) {
    if (!step()) return;
    SIM.acc -= DT;
    n++;
  }
  if (n >= most) SIM.acc = 0;
}
