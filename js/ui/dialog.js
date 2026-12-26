import { SIM } from '../core/state.js';
import { $, $1 } from './dom.js';

export const LAYERS = [
  'lost',
  'boot',
  'consent',
  'faceWait',
  'tip',
  'crash',
  'report',
  'ob',
  'start',
  'freeSpot',
  'settings',
  'help',
  'pause',
];
const FIRST_FOCUS = {
  lost: '#lostT',
  consent: '#consentCard',
  faceWait: '#fwT',
  tip: '#tipT',
  crash: '#crashT',
  pause: '#bResume',
};
const COVERS_DIALOGS = 'tRotate';
const FOCUSABLE = 'button, input, select, a[href], summary, [tabindex="0"]';

const layer = { top: null, back: new Map(), inert: new Set() };

const isOpen = (id) => {
  const el = $(id);
  return !!el && !el.hidden && !el.classList.contains('out');
};
const isShown = (el) => el.isConnected && el.getClientRects().length > 0;

export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled && isShown(el));
}

function setInert(top) {
  for (const el of layer.inert) el.inert = false;
  layer.inert.clear();
  if (!top) return;
  for (const el of document.body.children) {
    if (!(el instanceof HTMLElement) || el === top || el.inert || el.tagName === 'SCRIPT') continue;
    if (el.id === COVERS_DIALOGS) continue;
    el.inert = true;
    layer.inert.add(el);
  }
}

export const dialogOpen = () => !!layer.top;

export function syncDialogs(focusEl = null) {
  const id = LAYERS.find(isOpen) || null;
  if (id === layer.top) {
    if (focusEl) focusEl.focus({ preventScroll: true });
    return;
  }
  const closed = layer.top;
  const active = document.activeElement;
  layer.top = id;
  setInert(id ? $(id) : null);
  if (id && !layer.back.has(id) && active instanceof HTMLElement && active !== document.body)
    layer.back.set(id, active);
  const back = closed && !isOpen(closed) ? layer.back.get(closed) : null;
  if (closed && !isOpen(closed)) layer.back.delete(closed);
  const target = focusEl || (back && isShown(back) && !back.closest('[inert]') ? back : null);
  const first = id && FIRST_FOCUS[id] ? $1(FIRST_FOCUS[id]) : null;
  if (target) target.focus({ preventScroll: true });
  else if (first) first.focus({ preventScroll: true });
  else if (SIM.state === 'drive' && active instanceof HTMLElement) active.blur();
}

export function openDialog(el, focusEl = null) {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) layer.back.set(el.id, active);
  else layer.back.delete(el.id);
  el.hidden = false;
  syncDialogs(focusEl);
}

export function closeDialog(el) {
  el.hidden = true;
  syncDialogs();
}

function keepTabInside(ev) {
  if (ev.key !== 'Tab' || !layer.top) return;
  const root = $(layer.top);
  const list = focusables(root);
  if (!list.length) {
    ev.preventDefault();
    return;
  }
  const active = document.activeElement;
  const first = list[0];
  const last = list[list.length - 1];
  const inside = root.contains(active);
  if (ev.shiftKey ? !inside || active === first || !list.includes(active) : !inside || active === last) {
    ev.preventDefault();
    (ev.shiftKey ? last : first).focus();
  }
}

export function bindDialogs() {
  const watcher = new MutationObserver(() => syncDialogs());
  for (const id of LAYERS)
    if ($(id)) watcher.observe($(id), { attributes: true, attributeFilter: ['hidden', 'class'] });
  window.addEventListener('keydown', keepTabInside, true);
  syncDialogs();
}
