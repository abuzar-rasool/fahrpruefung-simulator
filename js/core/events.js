export const BUS = {};
export function busOn(ev, fn) {
  (BUS[ev] || (BUS[ev] = [])).push(fn);
}
export function busEmit(ev, ...args) {
  for (const fn of BUS[ev] || []) {
    try {
      fn(...args);
    } catch (e) {
      console.error('[' + ev + ']', e);
    }
  }
}
