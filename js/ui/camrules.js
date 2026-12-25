export const FACE_LOST_MS = 1500;
export const FACE_TURNED_MS = 4500;

export const CAM_FREE =
  typeof navigator !== 'undefined' &&
  typeof location !== 'undefined' &&
  (navigator.webdriver || /[?&](nointro|debug)/.test(location.search)) &&
  !/[?&]onboard/.test(location.search);

export const camInUse = (opt) => opt.cam === true && opt.htSetup === 'done';

export const camOffered = ({ camFree, device, there, opt }) =>
  !camFree && device === 'desktop' && there && !camInUse(opt);

const opensDrive = (search) => /[?&](go|lesson)=/.test(search);
export const camAsked = ({ offered, opt, search }) => offered && !opt.cam && !opt.htSetup && !opensDrive(search);

export function faceSeen(ht, now) {
  if (ht.on && ht.face) return 'ok';
  if (ht.on) {
    const dt = now - ht.seen;
    if ((ht.dsh || ht.dAhead || Math.abs(ht.rel?.ya ?? 0) > 0.3) && dt <= FACE_TURNED_MS) return 'turned';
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
