import { escHtml } from '../core/util.js';
import { busOn } from '../core/events.js';
import { $, bi, tx } from './dom.js';
import { admitToast, faultIcon, faultLabel, faultTitle, toastMs } from './faulttitles.js';
import { icon } from './icons.js';

const OUT_MS = 180;
const LONG_TITLE = 18;
let live = [];

export const domOrder = (list) => list.slice().reverse();

export function cardClass(f, shownTitle) {
  const note = faultLabel(f).kind === 'note' ? ' note' : '';
  return 'toast s' + Math.min(3, f.sev) + note + (shownTitle.length > LONG_TITLE ? ' long' : '');
}

export function cardHtml(f, count, key) {
  const title = faultTitle(f);
  return (
    '<span class="ti">' +
    icon(faultIcon(f)) +
    '</span><span class="tt">' +
    bi(escHtml(title.de), escHtml(title.en)) +
    '</span>' +
    (count > 1 ? '<span class="tn">×' + count + '</span>' : '') +
    (key && f.sev > 0
      ? '<span class="tk"><kbd class="kc q">' + escHtml(key) + '</kbd>' + bi('Tipp', 'Tip') + '</span>'
      : '') +
    '<i class="td" style="--ms:' +
    toastMs(f) +
    'ms"></i>'
  );
}

function label(entry) {
  const f = entry.fault;
  const title = faultTitle(f);
  const kind = faultLabel(f);
  const shown = tx(title.de, title.en);
  entry.el.className = cardClass(f, shown);
  entry.el.setAttribute('aria-label', tx(kind.de, kind.en) + ': ' + shown);
}

function render(entry) {
  label(entry);
  entry.el.innerHTML = cardHtml(entry.fault, entry.count, entry.key);
}

function arm(entry) {
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => dismiss(entry), toastMs(entry.fault));
}

function forget(entry) {
  clearTimeout(entry.timer);
  live = live.filter((q) => q !== entry);
}

function dismiss(entry) {
  forget(entry);
  entry.el.classList.add('out');
  setTimeout(() => {
    entry.el.remove();
  }, OUT_MS);
}

function evict(entry) {
  forget(entry);
  entry.el.remove();
}

function place(box) {
  for (const el of box.querySelectorAll('.toast.out')) el.remove();
  domOrder(live).forEach((q, i) => {
    if (box.children[i] !== q.el) box.insertBefore(q.el, box.children[i] || null);
  });
}

export function toastStep(list, f, now) {
  const decision = admitToast(list, f, now);
  if (!decision) return null;
  const same = decision.refresh;
  if (same) {
    if (f.sev >= same.sev) same.fault = f;
    same.sev = same.fault.sev;
    same.count++;
    same.t = now;
    return { list: list.filter((q) => q !== same).concat(same), entry: same, fresh: false, evicted: [] };
  }
  const entry = { code: f.code, sev: f.sev, t: now, count: 1, fault: f, key: '', el: null, timer: 0 };
  return {
    list: list.filter((q) => !decision.evict.includes(q)).concat(entry),
    entry,
    fresh: true,
    evicted: decision.evict,
  };
}

export function toastShow(f, opts = {}) {
  const box = $('toasts');
  if (!box) return false;
  live = live.filter((q) => q.el.isConnected);
  const next = toastStep(live, f, performance.now());
  if (!next) return false;
  for (const q of next.evicted) evict(q);
  live = next.list;
  const entry = next.entry;
  entry.key = opts.key || '';
  if (next.fresh) {
    entry.el = document.createElement('div');
    entry.el.setAttribute('role', 'status');
  }
  entry.onClick = opts.onClick || null;
  entry.el.onclick = entry.onClick
    ? () => {
        const fn = entry.onClick;
        dismiss(entry);
        fn(entry.fault);
      }
    : null;
  render(entry);
  entry.el.classList.toggle('clickable', !!entry.onClick);
  place(box);
  arm(entry);
  return true;
}

export function toastsClear() {
  for (const q of live) clearTimeout(q.timer);
  live = [];
  const box = $('toasts');
  if (box) box.replaceChildren();
}

busOn('driveStart', toastsClear);
busOn('settingChanged', (k) => {
  if (k === 'lang') live.forEach(label);
});
