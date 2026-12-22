import { clamp } from '../core/util.js';
import { busOn } from '../core/events.js';
import { SIM } from '../core/state.js';
import { AP } from '../sim/autopilot.js';
import { INPUT } from '../input/controls.js';
import { P, playerAction } from '../sim/player.js';
import { sfx } from '../audio/sound.js';
import { $ } from '../ui/dom.js';
import { repeatInstruction } from '../ui/hud.js';
import { togglePause } from '../ui/menu.js';

const STEER_PX = 90;
const HOLDS = { tGas: 'gas', tBrake: 'brake', tClutch: 'clutch', lkM: 'mirror', lkL: 'shL', lkR: 'shR' };
const TAPS = {
  indL: 'indL',
  indR: 'indR',
  lpHand: 'hand',
  lpLight: 'lights',
  lpWip: 'wiper',
  tGearUp: 'gearUp',
  tGearDn: 'gearDn',
};

const driving = () => SIM.state === 'drive' && !AP.on;

export function touchOn() {
  return document.documentElement.classList.contains('touch');
}

function useTouch() {
  if (touchOn()) return;
  document.documentElement.classList.add('touch');
  touchLayout();
}

function leaveTouch() {
  document.documentElement.classList.remove('touch');
  INPUT.touchSteer = null;
  for (const code of INPUT.held) if (code.startsWith('Touch:')) INPUT.held.delete(code);
}

function keyboardTakesOver(ev) {
  if (!touchOn() || window.matchMedia('(pointer: coarse)').matches) return;
  if (Object.values(INPUT.map).some((codes) => codes.includes(ev.code))) leaveTouch();
}

function touchLayout() {
  const manual = !!P.manual;
  $('tClutch').hidden = !manual;
  $('tGearUp').hidden = !manual;
  $('tGearDn').hidden = !manual;
}

function hold(el, act) {
  const token = 'Touch:' + act;
  const press = (ev) => {
    ev.preventDefault();
    if (!touchOn() || (SIM.state !== 'drive' && SIM.state !== 'onboard')) return;
    el.setPointerCapture(ev.pointerId);
    el.classList.add('down');
    if (['mirror', 'shL', 'shR'].includes(act)) INPUT.tap = act;
    INPUT.held.add(token);
  };
  const release = () => {
    el.classList.remove('down');
    INPUT.held.delete(token);
  };
  el.addEventListener('pointerdown', press);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
}

function tap(el, act) {
  el.addEventListener('pointerdown', (ev) => {
    if (!touchOn() || !driving()) return;
    ev.preventDefault();
    playerAction(act);
    sfx(act === 'hand' ? 'hand' : 'click');
  });
}

function bindWheel() {
  const zone = $('tWheel');
  const rim = $('tWheelRim');
  let id = null;
  let x0 = 0;
  const show = (s) => {
    rim.style.transform = `rotate(${Math.round(s * 120)}deg)`;
  };
  zone.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!driving() || id !== null) return;
    id = ev.pointerId;
    x0 = ev.clientX;
    zone.setPointerCapture(id);
    zone.classList.add('down');
    INPUT.touchSteer = 0;
  });
  zone.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== id) return;
    const s = clamp((ev.clientX - x0) / STEER_PX, -1, 1);
    INPUT.touchSteer = s;
    show(s);
  });
  const end = (ev) => {
    if (ev.pointerId !== id) return;
    id = null;
    zone.classList.remove('down');
    INPUT.touchSteer = null;
    show(0);
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
  zone.addEventListener('lostpointercapture', end);
}

function landscapeLock() {
  const el = document.documentElement;
  if (!touchOn() || document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
    .catch(() => {});
}

export function bindTouch() {
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) useTouch();
  window.addEventListener('touchstart', useTouch, { passive: true, capture: true });
  window.addEventListener('keydown', keyboardTakesOver, true);
  for (const [id, act] of Object.entries(HOLDS)) hold($(id), act);
  for (const [id, act] of Object.entries(TAPS)) tap($(id), act);
  bindWheel();
  busOn('driveStart', touchLayout);
  $('gearbox').addEventListener('pointerdown', (ev) => {
    if (!touchOn() || !driving() || P.manual) return;
    ev.preventDefault();
    playerAction('gear');
    sfx('click');
  });
  $('tPause').addEventListener('click', () => {
    if (SIM.state === 'drive' || SIM.state === 'pause') togglePause();
  });
  $('tRepeat').addEventListener('click', () => {
    if (SIM.state === 'drive') repeatInstruction();
  });
  for (const b of document.querySelectorAll('.mode')) b.addEventListener('click', landscapeLock);
  window.addEventListener('blur', () => {
    INPUT.touchSteer = null;
  });
}
