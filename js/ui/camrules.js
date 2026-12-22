export const FACE_LOST_MS = 1500;
export const FACE_TURNED_MS = 4500;

export const camInUse = (opt) => !!opt.cam && opt.htSetup === 'done';

export function faceSeen(ht, now) {
  if (ht.on && ht.face) return 'ok';
  if (ht.on) {
    const dt = now - ht.seen;
    if ((ht.dsh || Math.abs(ht.rel?.ya ?? 0) > 0.3) && dt <= FACE_TURNED_MS) return 'turned';
    return dt > FACE_LOST_MS ? 'lost' : 'ok';
  }
  return ht.starting ? 'wait' : 'off';
}

export function faceGuardOn({ camFree, mode, opt, phase }) {
  return !camFree && mode !== 'demo' && !!opt.cam && phase === 'drive';
}

export function faceGuardNext(state, face) {
  const fine = face === 'ok' || face === 'turned';
  if (state === 'drive' && !fine) return 'look';
  if (state === 'look' && fine) return 'drive';
  return state;
}
