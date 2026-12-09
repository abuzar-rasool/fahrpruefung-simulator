export const FACE_LOST_MS = 1500;

export const camSkipped = (opt) => !opt.cam && opt.htSetup === 'skip';

export const camReady = (opt) => camSkipped(opt) || !!(opt.cam && opt.htSetup === 'done');

export function camNeeded({ camFree, opt, ht }) {
  if (camFree || camSkipped(opt)) return false;
  return !camReady(opt) || (!ht.on && !ht.starting && !!ht.err);
}

export function driveGate({ setupOpen, needsCam }) {
  if (setupOpen) return 'wait';
  return needsCam ? 'setup' : 'start';
}

export function faceSeen(ht, now) {
  if (ht.on && ht.face) return 'ok';
  if (ht.on) return now - ht.seen > FACE_LOST_MS ? 'lost' : 'ok';
  return ht.starting ? 'wait' : 'off';
}

export function faceGuardOn({ camFree, mode, opt, phase }) {
  return !camFree && mode !== 'demo' && !!opt.cam && phase === 'drive';
}

export function faceGuardNext(state, face) {
  if (state === 'drive' && face !== 'ok') return 'look';
  if (state === 'look' && face === 'ok') return 'drive';
  return state;
}
