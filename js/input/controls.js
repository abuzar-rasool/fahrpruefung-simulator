// Controls: the action table with default keys, the user's key bindings, held keys, and gamepads / wheels.
// readControls() turns all of it into one plain snapshot for the car physics (sim/player.js).
import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { P, playerAction } from '../sim/player.js';

export const ACTIONS = [
  ['gas', 'Gas', 'Accelerate', ['ArrowUp', 'KeyW']], ['brake', 'Bremse', 'Brake', ['ArrowDown', 'KeyS']],
  ['left', 'Links lenken', 'Steer left', ['ArrowLeft', 'KeyA']], ['right', 'Rechts lenken', 'Steer right', ['ArrowRight', 'KeyD']],
  ['indL', 'Blinker links', 'Indicator left', ['KeyQ']], ['indR', 'Blinker rechts', 'Indicator right', ['KeyE']],
  ['shL', 'Schulterblick links', 'Shoulder check left', ['KeyZ']], ['shR', 'Schulterblick rechts', 'Shoulder check right', ['KeyX']],
  ['mirror', 'Spiegelblick', 'Mirror check', ['KeyM']], ['gear', 'Gang D / N / R', 'Gear D / N / R', ['KeyR']],
  ['clutch', 'Kupplung (Schaltgetriebe)', 'Clutch (manual)', ['KeyC']], ['gearUp', 'Gang hoch', 'Shift up', ['KeyF']], ['gearDn', 'Gang runter', 'Shift down', ['KeyV']],
  ['hand', 'Handbremse', 'Handbrake', ['Space']], ['lights', 'Abblendlicht', 'Headlights', ['KeyL']], ['wiper', 'Scheibenwischer', 'Wipers', ['KeyJ']],
  ['lim', 'Geschwindigkeitsbegrenzer', 'Speed limiter', ['KeyB']], ['horn', 'Hupe', 'Horn', ['KeyH']], ['recenter', 'Kopf-Tracking zentrieren', 'Re-centre head tracking', ['KeyK']],
];
// Gamepad and wheel buttons arrive as virtual key codes ('Pad:gas' ...) so held actions work like keys
export const INPUT = { held: new Set(), map: {}, mouseX: 0, pressed: [], pad: null };
// saved: the user's key bindings from storage; anything that is not a list of key codes falls back to the default
export function inputLoadMap(saved) {
  for (const a of ACTIONS) {
    const own = saved && Array.isArray(saved[a[0]]) ? saved[a[0]].filter((c) => typeof c === 'string' && /^[A-Za-z0-9]{1,24}$/.test(c)) : null;
    INPUT.map[a[0]] = (own && own.length ? own : a[3]).concat(['Pad:' + a[0]]);
  }
}
export const down = (act) => INPUT.map[act].some((c) => INPUT.held.has(c));

// Gamepads and wheels. A pad with the standard layout uses stick and triggers; anything else is
// treated as a wheel with pedals (Logitech G29/G920/G923, Thrustmaster ...): the rim angle is
// passed through 1:1 and pedal axes are found from their resting position or the learnt map.
export function padRead() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((g) => g && g.connected && g.axes.length >= 1) : [];
  const pad = pads.find((g) => g.mapping !== 'standard' && g.axes.length >= 3) || pads.find((g) => g.axes.length >= 2) || null;
  if (!pad) { INPUT.pad = null; return null; }
  const st = INPUT.pad && INPUT.pad.id === pad.id ? INPUT.pad : (INPUT.pad = { id: pad.id, rest: pad.axes.slice(), was: {}, wheel: pad.mapping !== 'standard' && pad.axes.length >= 3 });
  const out = { steer: null, gas: null, brake: null, clutch: null, wheel: st.wheel, look: null };
  const map = (SIM.opt && SIM.opt.padMap && SIM.opt.padMap.id === pad.id) ? SIM.opt.padMap : null;
  const pedal = (i) => (i == null || i >= pad.axes.length ? null : clamp(Math.abs(pad.axes[i] - (map && map.rest ? map.rest[i] : st.rest[i])) / (Math.abs(map && map.rest ? map.rest[i] : st.rest[i]) > 0.5 ? 2 : 1), 0, 1));
  const btn = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const H = INPUT.held, hold = (act, on) => (on ? H.add('Pad:' + act) : H.delete('Pad:' + act));
  if (st.wheel) {
    out.steer = pad.axes[0];
    const cand = []; for (let i = 1; i < pad.axes.length; i++) if (Math.abs(st.rest[i]) > 0.85) cand.push(i);
    const gi = map ? map.gas : cand[0], bi = map ? map.brake : cand[1], ci = map ? map.clutch : cand[2];
    out.gas = pedal(gi); out.brake = pedal(bi); out.clutch = pedal(ci);
    // Paddles: gears with the manual box, indicators with the automatic
    const pr = [[4, P.manual ? 'gearUp' : 'indR'], [5, P.manual ? 'gearDn' : 'indL'], [0, 'hand'], [1, 'mirror'], [2, 'lights'], [3, 'gear'], [6, 'shR'], [7, 'shL'], [8, 'lim'], [10, 'horn']];
    for (const [i, act] of pr) {
      const b = btn(i);
      if (['mirror', 'shL', 'shR', 'horn'].includes(act)) hold(act, b); else if (b && !st.was[i]) playerAction(act);
      st.was[i] = b;
    }
  } else {
    const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
    if (rt > 0.03) out.gas = rt; if (lt > 0.03) out.brake = lt;
    if (Math.abs(pad.axes[0]) > 0.06) out.steer = Math.sign(pad.axes[0]) * Math.pow((Math.abs(pad.axes[0]) - 0.06) / 0.94, 1.7);
    out.look = pad.axes.length >= 4 && Math.abs(pad.axes[2]) > 0.15 ? -pad.axes[2] * 1.9 : null;
    for (const [i, act] of [[4, 'indL'], [5, 'indR'], [0, 'hand'], [3, 'gear'], [2, 'lim'], [12, 'gearUp'], [13, 'gearDn'], [9, 'lights']]) { const b = btn(i); if (b && !st.was[i]) playerAction(act); st.was[i] = b; }
    hold('mirror', btn(1)); hold('shL', btn(14)); hold('shR', btn(15)); hold('clutch', btn(10)); hold('horn', btn(11));
  }
  out.pad = pad; return out;
}
export function padRumble(strong, weak, ms) {
  const pad = INPUT.pad && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.id === INPUT.pad.id) : null;
  if (!pad || !pad.vibrationActuator || performance.now() - (INPUT.rumbleT || 0) < ms) return;
  INPUT.rumbleT = performance.now(); try { pad.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch (e) { /* not supported */ }
}


// What the driver's hands and feet do this frame, from keyboard, mouse and gamepad / wheel
export function readControls() {
  return {
    gas: down('gas'), brake: down('brake'), left: down('left'), right: down('right'), clutch: down('clutch'), horn: down('horn'),
    kick: INPUT.held.has('ShiftLeft') || INPUT.held.has('ShiftRight'), pad: padRead(), mouseX: INPUT.mouseX, rumble: padRumble,
  };
}
