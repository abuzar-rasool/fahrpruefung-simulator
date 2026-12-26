import { escHtml } from '../core/util.js';
import { INPUT, keyWorks } from '../input/controls.js';
import { P } from '../sim/player.js';
import { bi } from './dom.js';
import { keyLabel } from './settings.js';

const PAD = {
  lights: 'Menu',
  pause: 'View',
  hand: 'A',
  gas: 'RT',
  brake: 'LT',
  left: 'L-Stick',
  right: 'L-Stick',
  indL: 'LB',
  indR: 'RB',
  mirror: 'B',
  gear: 'Y',
  gearUp: 'D-Pad ▲',
  gearDn: 'D-Pad ▼',
  clutch: ['L-Stick drücken', 'Press L-Stick'],
  shL: 'D-Pad ◀',
  shR: 'D-Pad ▶',
  test: 'X',
};
const WHEEL = {
  clutch: ['Kupplungspedal', 'Clutch pedal'],
  gearUp: 'B5',
  gearDn: 'B6',
  lights: 'B3',
  hand: 'B1',
  gas: ['Gaspedal', 'Gas pedal'],
  brake: ['Bremspedal', 'Brake pedal'],
  left: ['Lenkrad', 'Wheel'],
  right: ['Lenkrad', 'Wheel'],
  indL: 'B6',
  indR: 'B5',
  mirror: 'B2',
  gear: 'B4',
  shL: 'B8',
  shR: 'B7',
};
const WHEEL_MANUAL = { indL: 'B9', indR: 'B10' };
const SEEN = { frame: 0, padT: 0, keyT: 0, kind: 'keys' };

export const onTouch = () => document.documentElement.classList.contains('touch');

function padActive() {
  const st = INPUT.pad;
  if (!st || !navigator.getGamepads) return false;
  const pad = [...navigator.getGamepads()].find((g) => g && g.id === st.id);
  if (!pad) return false;
  if (pad.buttons.some((b) => b && (b.pressed || b.value > 0.2))) return true;
  const rest = st.rest || [];
  return pad.axes.some((a, i) => Math.abs(a - (st.wheel ? rest[i] || 0 : 0)) > (st.wheel ? 0.05 : 0.3));
}

export function inputKind() {
  if (onTouch()) return 'touch';
  if (!INPUT.pad) return 'keys';
  if (++SEEN.frame % 10 === 0) {
    if (padActive()) SEEN.padT = performance.now();
    SEEN.kind = SEEN.padT > SEEN.keyT ? (INPUT.pad.wheel ? 'wheel' : 'pad') : 'keys';
  }
  return SEEN.kind;
}

export function capsBind() {
  window.addEventListener('keydown', () => (SEEN.keyT = performance.now()), true);
}

const FIXED = { pause: ['Escape'] };
const keyOf = (action) => (FIXED[action] || INPUT.map[action] || []).find((c) => !/^(Pad|Touch):/.test(c)) || '';

export function capsKey(actions, kind) {
  let key = kind;
  for (const action of actions) key += '|' + (keyWorks(action) ? keyOf(action) : '');
  return key;
}

function wheelCap(action) {
  if (action === 'clutch' && !INPUT.pad?.clutchPedal) return null;
  if (!P.manual && /^gear(Up|Dn)$/.test(action)) return null;
  return (P.manual && WHEEL_MANUAL[action]) || WHEEL[action];
}

function capText(action, kind) {
  if (!keyWorks(action)) return '';
  const fixed = kind === 'pad' ? PAD[action] : kind === 'wheel' ? wheelCap(action) : null;
  if (Array.isArray(fixed)) return bi(escHtml(fixed[0]), escHtml(fixed[1]));
  if (fixed) return escHtml(fixed);
  const code = keyOf(action);
  if (code === 'Escape') return 'Esc';
  return code ? escHtml(keyLabel(code)) : '';
}

export function capsHtml(actions, kind) {
  if (kind === 'touch') return '';
  const caps = new Set(actions.map((action) => capText(action, kind)).filter(Boolean));
  return [...caps].map((cap) => '<kbd class="kc">' + cap + '</kbd>').join('');
}
