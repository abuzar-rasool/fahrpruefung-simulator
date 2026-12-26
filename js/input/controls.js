import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { P, playerAction } from '../sim/player.js';

export const ACTIONS = [
  { id: 'gas', group: 'drive', de: 'Gas', en: 'Accelerate', keys: ['ArrowUp', 'KeyW'] },
  { id: 'brake', group: 'drive', de: 'Bremse', en: 'Brake', keys: ['ArrowDown', 'KeyS'] },
  { id: 'left', group: 'drive', de: 'Links lenken', en: 'Steer left', keys: ['ArrowLeft', 'KeyA'] },
  { id: 'right', group: 'drive', de: 'Rechts lenken', en: 'Steer right', keys: ['ArrowRight', 'KeyD'] },
  { id: 'indL', group: 'look', de: 'Blinker links', en: 'Indicator left', keys: ['KeyQ'] },
  { id: 'indR', group: 'look', de: 'Blinker rechts', en: 'Indicator right', keys: ['KeyE'] },
  { id: 'shL', group: 'look', de: 'Schulterblick links', en: 'Shoulder check left', keys: ['KeyZ'] },
  { id: 'shR', group: 'look', de: 'Schulterblick rechts', en: 'Shoulder check right', keys: ['KeyX'] },
  { id: 'mirror', group: 'look', de: 'Spiegelblick', en: 'Mirror check', keys: ['KeyM'] },
  { id: 'hazard', group: 'look', de: 'Warnblinker', en: 'Hazard lights', keys: ['KeyB'] },
  { id: 'gear', group: 'drive', de: 'Gang D / N / R', en: 'Gear D / N / R', keys: ['KeyR'] },
  { id: 'clutch', group: 'drive', de: 'Kupplung (Schaltgetriebe)', en: 'Clutch (manual)', keys: ['KeyC'] },
  { id: 'gearUp', group: 'drive', de: 'Gang hoch', en: 'Shift up', keys: ['KeyF'] },
  { id: 'gearDn', group: 'drive', de: 'Gang runter', en: 'Shift down', keys: ['KeyV'] },
  { id: 'hand', group: 'drive', de: 'Handbremse', en: 'Handbrake', keys: ['Space'] },
  { id: 'lights', group: 'car', de: 'Abblendlicht', en: 'Headlights', keys: ['KeyL'] },
  { id: 'wiper', group: 'car', de: 'Scheibenwischer', en: 'Wipers', keys: ['KeyJ'] },
  { id: 'horn', group: 'car', de: 'Hupe', en: 'Horn', keys: ['KeyH'] },
  { id: 'recenter', group: 'car', de: 'Kopf-Tracking zentrieren', en: 'Re-centre head tracking', keys: ['KeyK'] },
  { id: 'repeat', group: 'car', de: 'Letzte Ansage wiederholen', en: 'Repeat the last instruction', keys: ['KeyI'] },
  {
    id: 'test',
    group: 'car',
    de: 'Probeprüfung an der Prüfstelle starten',
    en: 'Start the mock test at the test centre',
    keys: ['Enter'],
  },
];
export const CLUSTERS = {
  arrows: { gas: 'ArrowUp', brake: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  wasd: { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD' },
};
const LOOKS = { mirror: ['gas', 'KeyM'], shL: ['left', 'KeyZ'], shR: ['right', 'KeyX'] };
const LAYOUTS = Object.keys(CLUSTERS);
function layoutKeys(name, { id, keys }) {
  const [hand, other] = name === 'arrows' ? [CLUSTERS.arrows, CLUSTERS.wasd] : [CLUSTERS.wasd, CLUSTERS.arrows];
  if (hand[id]) return [hand[id]];
  return LOOKS[id] ? [other[LOOKS[id][0]], LOOKS[id][1]] : keys;
}
export const layoutOf = (code) => LAYOUTS.find((name) => Object.values(CLUSTERS[name]).includes(code)) || null;
export const INPUT = {
  layout: null,
  held: new Set(),
  map: {},
  mouseX: 0,
  pressed: [],
  pad: null,
  touchSteer: null,
  lookKeys: true,
  steeredByKeys: true,
};
const LOOK_ACTIONS = ['mirror', 'shL', 'shR'];
export const keyWorks = (act) => INPUT.lookKeys || !LOOK_ACTIONS.includes(act);
const isCode = (c) => typeof c === 'string' && /^[A-Za-z0-9]{1,24}$/.test(c);
const withDevices = (id, keys) => keys.concat(['Pad:' + id, 'Touch:' + id]);
export function useLayout(name) {
  INPUT.layout = LAYOUTS.includes(name) ? name : null;
  for (const a of ACTIONS) INPUT.map[a.id] = withDevices(a.id, INPUT.layout ? layoutKeys(INPUT.layout, a) : a.keys);
}
const sameKeys = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);
export function inputLoadMap(saved, layout = null) {
  const own = ({ id }) => (Array.isArray(saved?.[id]) ? saved[id].filter(isCode) : []);
  const changed = ACTIONS.some((a) => own(a).length && !sameKeys(own(a), a.keys));
  if (LAYOUTS.includes(layout) || !changed) {
    useLayout(layout);
    return;
  }
  INPUT.layout = 'own';
  const taken = new Set(ACTIONS.flatMap(own));
  for (const a of ACTIONS) {
    const chosen = own(a);
    INPUT.map[a.id] = withDevices(a.id, chosen.length ? chosen : a.keys.filter((c) => !taken.has(c)));
  }
}
export const keyUnused = (code) =>
  !Object.entries(INPUT.map).some(
    ([act, codes]) => codes.includes(code) && (act !== 'clutch' || SIM.opt.trans === 'manual'),
  );
export const down = (act) => INPUT.map[act].some((c) => INPUT.held.has(c));

let padSettling = false;
export function padSettle() {
  padSettling = true;
}

function padRead() {
  const settling = padSettling;
  padSettling = false;
  const pads = navigator.getGamepads
    ? [...navigator.getGamepads()].filter((g) => g && g.connected && g.axes.length >= 1)
    : [];
  const pad =
    pads.find((g) => g.mapping !== 'standard' && g.axes.length >= 3) || pads.find((g) => g.axes.length >= 2) || null;
  if (!pad) {
    INPUT.pad = null;
    return null;
  }
  const st =
    INPUT.pad && INPUT.pad.id === pad.id
      ? INPUT.pad
      : (INPUT.pad = {
          id: pad.id,
          rest: pad.axes.slice(),
          was: {},
          wheel: pad.mapping !== 'standard' && pad.axes.length >= 3,
        });
  const out = { steer: null, gas: null, brake: null, clutch: null, wheel: st.wheel, look: null };
  const map = SIM.opt && SIM.opt.padMap && SIM.opt.padMap.id === pad.id ? SIM.opt.padMap : null;
  const pedal = (i) =>
    i == null || i >= pad.axes.length
      ? null
      : clamp(
          Math.abs(pad.axes[i] - (map && map.rest ? map.rest[i] : st.rest[i])) /
            (Math.abs(map && map.rest ? map.rest[i] : st.rest[i]) > 0.5 ? 2 : 1),
          0,
          1,
        );
  const btn = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const H = INPUT.held;
  const hold = (act, on) => (on ? H.add('Pad:' + act) : H.delete('Pad:' + act));
  if (st.wheel) {
    out.steer = pad.axes[0];
    const cand = [];
    for (let i = 1; i < pad.axes.length; i++) if (Math.abs(st.rest[i]) > 0.85) cand.push(i);
    const gi = map ? map.gas : cand[0];
    const bi = map ? map.brake : cand[1];
    const ci = map ? map.clutch : cand[2];
    out.gas = pedal(gi);
    out.brake = pedal(bi);
    out.clutch = pedal(ci);
    st.clutchPedal = out.clutch != null;
    const pr = [
      { button: 4, act: P.manual ? 'gearUp' : 'indR' },
      { button: 5, act: P.manual ? 'gearDn' : 'indL' },
      { button: 0, act: 'hand' },
      { button: 1, act: 'mirror' },
      { button: 2, act: 'lights' },
      { button: 3, act: 'gear' },
      { button: 6, act: 'shR' },
      { button: 7, act: 'shL' },
      { button: 10, act: 'horn' },
    ];
    for (const { button: i, act } of pr) {
      const b = btn(i);
      if (['mirror', 'shL', 'shR', 'horn'].includes(act)) hold(act, b);
      else if (b && !st.was[i] && !settling) playerAction(act);
      st.was[i] = b;
    }
  } else {
    const rt = pad.buttons[7] ? pad.buttons[7].value : 0;
    const lt = pad.buttons[6] ? pad.buttons[6].value : 0;
    if (rt > 0.03) out.gas = rt;
    if (lt > 0.03) out.brake = lt;
    if (Math.abs(pad.axes[0]) > 0.06)
      out.steer = Math.sign(pad.axes[0]) * Math.pow((Math.abs(pad.axes[0]) - 0.06) / 0.94, 1.7);
    out.look = pad.axes.length >= 4 && Math.abs(pad.axes[2]) > 0.15 ? -pad.axes[2] * 1.9 : null;
    for (const [i, act] of [
      [4, 'indL'],
      [5, 'indR'],
      [0, 'hand'],
      [3, 'gear'],
      [12, 'gearUp'],
      [13, 'gearDn'],
      [9, 'lights'],
    ]) {
      const b = btn(i);
      if (b && !st.was[i] && !settling) playerAction(act);
      st.was[i] = b;
    }
    hold('mirror', btn(1));
    hold('shL', btn(14));
    hold('shR', btn(15));
    hold('clutch', btn(10));
    hold('horn', btn(11));
  }
  out.pad = pad;
  return out;
}
function padRumble(strong, weak, ms) {
  const pad =
    INPUT.pad && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.id === INPUT.pad.id) : null;
  if (!pad || !pad.vibrationActuator || performance.now() - (INPUT.rumbleT || 0) < ms) return;
  INPUT.rumbleT = performance.now();
  try {
    pad.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak });
  } catch (e) {}
}

function touchPad() {
  if (INPUT.touchSteer == null) return null;
  return { steer: INPUT.touchSteer, gas: null, brake: null, clutch: null, wheel: false, look: null };
}

const isKey = (code) => !code.startsWith('Pad:') && !code.startsWith('Touch:');
function steeringDevice(pad) {
  const held = INPUT.map.left.concat(INPUT.map.right).filter((c) => INPUT.held.has(c));
  if ((pad && pad.steer != null) || held.some((c) => !isKey(c))) INPUT.steeredByKeys = false;
  else if (held.length) INPUT.steeredByKeys = true;
  return INPUT.steeredByKeys;
}

export function readControls() {
  const pad = padRead() || touchPad();
  return {
    gas: down('gas'),
    brake: down('brake'),
    left: down('left'),
    right: down('right'),
    clutch: down('clutch'),
    horn: down('horn'),
    brakeReverses: !!SIM.opt.brakeReverse,
    kick: INPUT.held.has('ShiftLeft') || INPUT.held.has('ShiftRight'),
    pad,
    keySteer: steeringDevice(pad),
    mouseX: INPUT.mouseX,
    rumble: padRumble,
  };
}
