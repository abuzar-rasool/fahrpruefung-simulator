import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';

const PEDALS = ['gas', 'brake', 'clutch'];
const GAS_BRAKE_CLUTCH = { gas: 0, brake: 1 };
const CLUTCH_GAS_BRAKE = { gas: 1, brake: 2 };
const BRAKE_GAS_CLUTCH = { gas: 1, brake: 0 };
const KNOWN_WHEELS = {
  '46d:c299': CLUTCH_GAS_BRAKE,
  '46d:c29b': CLUTCH_GAS_BRAKE,
  '46d:c24f': CLUTCH_GAS_BRAKE,
  '46d:c266': CLUTCH_GAS_BRAKE,
  '44f:b677': BRAKE_GAS_CLUTCH,
  '44f:b696': BRAKE_GAS_CLUTCH,
  '44f:b67f': BRAKE_GAS_CLUTCH,
};
const USB_CHROME = /vendor:?\s*0*([0-9a-f]+)\s+product:?\s*0*([0-9a-f]+)/i;
const USB_OTHERS = /^0*([0-9a-f]{1,4})-0*([0-9a-f]{1,4})-/i;

function knownOrder(id) {
  const usb = USB_CHROME.exec(id) || USB_OTHERS.exec(id);
  return usb ? KNOWN_WHEELS[(usb[1] + ':' + usb[2]).toLowerCase()] : undefined;
}

const inRange = (v) => Number.isFinite(v) && Math.abs(v) <= 1.01;
const isPedal = (p) =>
  Number.isInteger(p?.axis) && p.axis > 0 && inRange(p.rest) && inRange(p.full) && Math.abs(p.full - p.rest) > 0.3;
const isSetUp = (own) => isPedal(own?.gas) && isPedal(own.brake) && (own.clutch == null || isPedal(own.clutch));
export function checkedPedals(saved) {
  return Object.fromEntries(
    Object.entries(saved && typeof saved === 'object' ? saved : {}).filter(([, o]) => isSetUp(o)),
  );
}
const ownPedals = (id) => (Object.hasOwn(SIM.opt.pedals, id) ? SIM.opt.pedals[id] : null);

export const connectedPads = () =>
  navigator.getGamepads ? [...navigator.getGamepads()].filter((g) => g && g.connected && g.axes.length >= 1) : [];
export const isWheel = (pad) => pad.mapping !== 'standard' && pad.axes.length >= 3;
export function wheelOf(pads) {
  const wheels = pads.filter(isWheel);
  return wheels.find((g) => ownPedals(g.id)) || wheels.find((g) => knownOrder(g.id)) || wheels[0] || null;
}

export const restsAtEnd = (v) => Math.abs(v) > 0.85 && inRange(v);
export function pedalsOf(id, rest) {
  const free = rest.flatMap((v, axis) => (axis > 0 && restsAtEnd(v) ? [{ axis, rest: v, full: -Math.sign(v) }] : []));
  const own = ownPedals(id);
  const order = knownOrder(id) || GAS_BRAKE_CLUTCH;
  const { gas, brake } = own || { gas: free[order.gas], brake: free[order.brake] };
  if (!gas || !brake) return {};
  return { gas, brake, clutch: own?.clutch || free.find((p) => p.axis !== gas.axis && p.axis !== brake.axis) };
}

export function pressedBy(axes, pedal, silent = null) {
  if (!pedal || pedal.axis >= axes.length) return null;
  if (silent?.[pedal.axis]) return 0;
  return clamp((axes[pedal.axis] - pedal.rest) / (pedal.full - pedal.rest), 0, 1);
}

export function readPedals(pad, seen) {
  if (seen.rest.every((v, i) => i === 0 || v === 0)) seen.rest = [seen.rest[0], ...pad.axes.slice(1)];
  seen.silent = pad.axes.map((v, i) => v === 0 && seen.silent?.[i] !== false);
  const pedals = pedalsOf(pad.id, seen.rest);
  const [gas, brake, clutch] = PEDALS.map((name) => pressedBy(pad.axes, pedals[name], seen.silent));
  return { gas, brake, clutch };
}
