import { isWheel, pressedBy, restsAtEnd } from './pedals.js';

const STILL = { seconds: 1, whenPressed: 4, noise: 0.05 };
const PRESSED = 0.5;
const HELD = 0.3;
const LET_GO = 0.15;
const SLACK = 0.04;

export const startSetup = (manual) => ({
  steps: manual ? ['gas', 'brake', 'clutch'] : ['gas', 'brake'],
  seen: new Map(),
  found: {},
  id: null,
  index: null,
  live: null,
  moving: 0,
  say: 'feet',
  done: false,
});

const nextStep = (setup) => setup.steps.find((step) => !setup.found[step]);
const near = (a, b, distance) => a.every((v, i) => i === 0 || Math.abs(v - b[i]) < distance);
const looksPressed = (axes, rest) => !!rest?.some((v, i) => i > 0 && restsAtEnd(v) && Math.abs(axes[i] - v) > LET_GO);

function learnRest(seen, axes, dt, knownRest) {
  if (seen.rest) {
    seen.rest = seen.rest.map((v, i) =>
      v !== null || axes[i] === 0 ? v : Math.abs(axes[i]) > 0.5 ? Math.sign(axes[i]) : 0,
    );
    return;
  }
  if (near(axes, seen.last, STILL.noise)) seen.still += dt;
  else Object.assign(seen, { still: 0, last: axes.slice() });
  if (seen.still < (looksPressed(axes, knownRest) ? STILL.whenPressed : STILL.seconds)) return;
  seen.rest = axes.map((v) => (v === 0 ? null : v));
}

function strongestMove(setup, ready) {
  const taken = Object.values(setup.found);
  let best = null;
  for (const pad of ready)
    setup.seen.get(pad.index).rest.forEach((rest, axis) => {
      const move = pad.axes[axis] - rest;
      if (axis === 0 || rest === null || !(Math.abs(rest) <= 1.01) || pad.axes[axis] === 0) return;
      if (taken.some((p) => p.axis === axis && Math.sign(p.full - p.rest) === Math.sign(move))) return;
      if (!best || Math.abs(move) > Math.abs(best.move)) best = { pad, axis, rest, move, full: pad.axes[axis] };
    });
  return best;
}

function followPedal(setup, ready, dt) {
  const { live } = setup;
  const best = live || strongestMove(setup, ready);
  if (!best) return;
  const pad = ready.find((g) => g.index === best.pad.index);
  const move = pad.axes[best.axis] - best.rest;
  setup.moving = Math.min(1, Math.abs(move) / (Math.abs(best.rest) > 0.5 ? 2 : 1));
  if (!live) {
    if (Math.abs(move) > PRESSED)
      Object.assign(setup, { live: { ...best, mark: 0, held: 0 }, id: pad.id, index: pad.index });
    return;
  }
  live.held += dt;
  if (Math.abs(move) > live.mark + SLACK) Object.assign(live, { mark: Math.abs(move), held: 0 });
  if (move * live.move > 0 && Math.abs(move) > Math.abs(live.move))
    Object.assign(live, { move, full: pad.axes[live.axis] });
  if (Math.abs(move) > LET_GO * Math.abs(live.move)) return;
  setup.found[nextStep(setup)] = { axis: live.axis, rest: live.rest + SLACK * live.move, full: live.full };
  Object.assign(setup, { live: null, moving: 0 });
}

export const pedalShown = (setup, step, axes) =>
  setup.found[step] ? pressedBy(axes, setup.found[step]) : step === nextStep(setup) ? setup.moving : 0;

export function setupStep(setup, pads, dt, knownRest = (_id) => null) {
  if (setup.done) return;
  const wheels = pads.filter(isWheel);
  for (const [index, { id }] of setup.seen)
    if (!wheels.some((g) => g.index === index && g.id === id)) {
      setup.seen.delete(index);
      if (index === setup.index) Object.assign(setup, { found: {}, live: null, id: null, index: null });
    }
  setup.moving = 0;
  for (const pad of wheels) {
    if (!setup.seen.has(pad.index))
      setup.seen.set(pad.index, { id: pad.id, last: pad.axes.slice(), still: 0, rest: null });
    learnRest(setup.seen.get(pad.index), pad.axes, dt, knownRest(pad.id));
  }
  const ready = wheels.filter((g) => setup.seen.get(g.index).rest && (setup.index === null || g.index === setup.index));
  if (nextStep(setup)) followPedal(setup, ready, dt);
  const step = nextStep(setup);
  if (!wheels.length) setup.say = 'plug';
  else if (!ready.length) setup.say = 'feet';
  else if (step) setup.say = setup.live?.held > HELD ? 'release' : step;
  else {
    setup.done = setup.steps.every((name) => pedalShown(setup, name, ready[0].axes) === 0);
    setup.say = setup.done ? 'done' : 'feet';
  }
}
