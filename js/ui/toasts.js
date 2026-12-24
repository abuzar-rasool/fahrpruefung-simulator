import { escHtml } from '../core/util.js';
import { busOn } from '../core/events.js';
import { $, bi } from './dom.js';
import { admitToast, faultIcon, faultLabel, faultTitle, toastMs } from './faulttitles.js';
import { icon } from './icons.js';

const HIDE_MS = 120;
let live = null;

export function cardClass(f) {
  const note = faultLabel(f).kind === 'note' ? ' note' : '';
  return 'toast s' + Math.min(3, f.sev) + note;
}

function explainHtml(key, touch) {
  if (touch) return '<span class="tk">' + bi('Erklärung ansehen', 'See explanation') + '</span>';
  const cap = '<kbd class="kc">' + escHtml(key) + '</kbd>';
  return '<span class="tk">' + bi('Erklärung mit', 'Explanation:') + ' ' + cap + '</span>';
}

export function cardHtml(f, count, { key = '', touch = false } = {}) {
  const title = faultTitle(f);
  const times = count > 1 ? '<span class="tn">×' + count + '</span>' : '';
  const line = '<span class="tt">' + bi(escHtml(title.de), escHtml(title.en)) + times + '</span>';
  if (f.sev === 0) return icon(faultIcon(f)) + line;
  const kind = faultLabel(f);
  return '<span class="tl">' + bi(kind.de, kind.en) + '</span>' + line + (key || touch ? explainHtml(key, touch) : '');
}

function render(entry) {
  const f = entry.fault;
  const inner = document.createElement(entry.onClick ? 'button' : 'div');
  inner.className = 'tc';
  inner.innerHTML = cardHtml(f, entry.count, entry);
  if (inner instanceof HTMLButtonElement) {
    inner.type = 'button';
    inner.onclick = () => {
      const open = entry.onClick;
      dismiss(entry);
      open(entry.fault);
    };
  }
  entry.el.className = cardClass(f);
  entry.el.setAttribute('role', f.sev > 0 ? 'alert' : 'status');
  entry.el.replaceChildren(inner);
}

function dismiss(entry) {
  clearTimeout(entry.timer);
  if (live === entry) live = null;
  entry.el.classList.add('out');
  setTimeout(() => entry.el.remove(), HIDE_MS);
}

export function toastStep(shown, f, now) {
  const decision = admitToast(shown, f, now);
  if (decision === 'drop') return null;
  if (decision === 'show') return { sev: f.sev, code: f.code, t: now, count: 1, fault: f };
  const fault = f.sev >= shown.sev ? f : shown.fault;
  return { ...shown, fault, sev: fault.sev, t: now, count: shown.count + 1 };
}

export function toastShow(f, { key = '', touch = false, onClick = null } = {}) {
  const box = $('toasts');
  if (!box) return false;
  if (live && !live.el.isConnected) live = null;
  const next = toastStep(live, f, performance.now());
  if (!next) return false;
  if (live) clearTimeout(live.timer);
  const el = live && live.code === next.code ? live.el : document.createElement('div');
  live = { ...next, el, key, touch, onClick, timer: 0 };
  render(live);
  if (el.parentNode !== box || box.childElementCount > 1) box.replaceChildren(el);
  live.timer = setTimeout(dismiss, toastMs(live.fault), live);
  return true;
}

export function toastsClear() {
  if (live) clearTimeout(live.timer);
  live = null;
  const box = $('toasts');
  if (box) box.replaceChildren();
}

busOn('driveStart', toastsClear);
busOn('keptDriving', toastsClear);
