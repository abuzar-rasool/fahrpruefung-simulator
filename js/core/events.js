// A tiny event bus, so optional parts (the developer live log, the town-number box) can follow the drive
// without the simulation knowing about them. Events: 'beforeDrive' (mode, the old drive is still there),
// 'driveStart' (mode), 'step' (dt), 'fault' (fault), 'examEnd', 'menu'. A failing listener never breaks the game.

export const BUS = {};
export function busOn(ev, fn) { (BUS[ev] || (BUS[ev] = [])).push(fn); }
export function busEmit(ev, ...args) { for (const fn of BUS[ev] || []) { try { fn(...args); } catch (e) { console.error('[' + ev + ']', e); } } }
