const PHONE_MAX_SHORT_SIDE = 600;

export function deviceType(win = window) {
  const coarse = !!(win.matchMedia && win.matchMedia('(pointer: coarse)').matches);
  if (!coarse) return 'desktop';
  const shortSide = Math.min(win.screen.width, win.screen.height);
  return shortSide < PHONE_MAX_SHORT_SIDE ? 'mobile' : 'tablet';
}
