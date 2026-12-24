import { gainNode, knob, loopSource } from './hearing.js';

const RATE_SMOOTH = 0.05;
const BLEND_SMOOTH = 0.06;

export function shareOf(marks, at, k) {
  const other = marks[at < marks[k] ? k - 1 : k + 1];
  return other === undefined ? 1 : Math.max(0, 1 - Math.abs(at - marks[k]) / Math.abs(other - marks[k]));
}

export function enginePlayer(ctx, out) {
  const pace = ctx.createConstantSource();
  pace.offset.value = 0.8;
  pace.start();
  const pulling = gainNode(ctx, out);
  const rolling = gainNode(ctx, out, 1);
  const halves = ctx.createChannelSplitter(2);
  halves.connect(pulling, 0);
  halves.connect(rolling, 1);
  const setPace = knob(ctx, pace.offset, RATE_SMOOTH, 0.002);
  const setPulling = knob(ctx, pulling.gain, BLEND_SMOOTH, 0.015);
  const setRolling = knob(ctx, rolling.gain, BLEND_SMOOTH, 0.015);
  let bank = null;
  let rows = [];
  let marks = [];

  function drop() {
    for (const row of rows) {
      row.source.stop();
      row.source.disconnect();
      row.tuning.disconnect();
      row.level.disconnect();
    }
    pace.disconnect();
    rows = [];
  }

  function load(next) {
    if (next === bank) return;
    drop();
    bank = next;
    const when = ctx.currentTime + 0.01;
    marks = bank.loops.map(({ speed }) => Math.log(speed));
    rows = bank.loops.map(({ speed, buffer }) => {
      const level = gainNode(ctx, halves);
      const source = loopSource(ctx, buffer, level, 0);
      const tuning = gainNode(ctx, source.playbackRate, 1000 / speed);
      pace.connect(tuning);
      source.start(when);
      return { source, tuning, level, set: knob(ctx, level.gain, BLEND_SMOOTH, 0.01) };
    });
  }

  return {
    load,
    set(speed, load) {
      setPace(speed / 1000);
      setPulling(load);
      setRolling(1 - load);
      const at = Math.log(Math.max(speed, 1));
      for (let k = 0; k < rows.length; k++) rows[k].set(shareOf(marks, at, k));
    },
  };
}
