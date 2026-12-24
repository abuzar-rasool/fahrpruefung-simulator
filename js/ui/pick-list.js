import { uiSfx } from '../audio/uisfx.js';

const STEP = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

const rowsOf = (list) => [...list.querySelectorAll('.pickRow')];
const isShown = (row) => row.getClientRects().length > 0;

export function checkRow(list, checked) {
  const rows = rowsOf(list);
  const stop = checked && isShown(checked) ? checked : rows.find(isShown) || checked;
  for (const row of rows) {
    row.setAttribute('aria-checked', String(row === checked));
    row.tabIndex = row === stop ? 0 : -1;
  }
  checked?.scrollIntoView({ block: 'nearest' });
}

export function bindPickList(list, { choose, confirm }) {
  list.addEventListener('click', (ev) => {
    const row = ev.target instanceof Element ? ev.target.closest('.pickRow') : null;
    if (!(row instanceof HTMLElement)) return;
    uiSfx('select');
    choose(row);
  });
  list.addEventListener('keydown', (ev) => {
    const rows = rowsOf(list).filter(isShown);
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at < 0) return;
    const step = STEP[ev.key];
    if (step) {
      ev.preventDefault();
      const row = rows[(at + step + rows.length) % rows.length];
      choose(row);
      row.focus({ preventScroll: true });
      uiSfx('hover');
    } else if (ev.key === 'Enter' && !ev.repeat) {
      ev.preventDefault();
      choose(rows[at]);
      confirm();
    }
  });
}
