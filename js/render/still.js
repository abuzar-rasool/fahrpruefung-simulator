const STILL_MS = 200;
const STANDING = ['pause', 'tip', 'crash'];

export function stillPicture() {
  let shown = '';
  let at = 0;
  return {
    due(state, now, adjusting = false) {
      if (state === 'report' || state === 'lost') return false;
      if (!STANDING.includes(state) || adjusting) {
        shown = '';
        return true;
      }
      if (state === shown && now - at < STILL_MS) return false;
      shown = state;
      at = now;
      return true;
    },
    redraw() {
      shown = '';
    },
  };
}
