import { SIM } from '../core/state.js';
import { busEmit, busOn } from '../core/events.js';
import { EX } from '../sim/examiner.js';
import { AP } from '../sim/autopilot.js';
import { P } from '../sim/player.js';
import { uiSfx } from '../audio/uisfx.js';
import { saveOpt } from './settings.js';

export const COACH_STEPS = ['hand', 'gas', 'steer', 'brake'];
export const COACH_TIMING = { delay: 0.75, hold: 0.75, optional: 12 };
const OPTIONAL = ['steer', 'brake'];
const MOVING = 1;

export function coachWanted({ mode, done, webdriver, search, lessonId = null }) {
  if (lessonId) return false;
  if (mode !== 'exam' && mode !== 'train') return false;
  if (/[?&]coach\b/.test(search)) return true;
  return !done && !webdriver && !/[?&]nointro\b/.test(search);
}

export function coachDid(did, snap) {
  const next = { ...did };
  const moving = snap.v > MOVING;
  if (!snap.hand) next.hand = true;
  if (moving && snap.throttle > 0.25) next.gas = true;
  if (moving && Math.abs(snap.wheel) > 1.2) next.steer = true;
  if (moving && snap.brakeIn > 0.25) next.brake = true;
  return next;
}

export const coachNext = (did) => COACH_STEPS.find((id) => !did[id]) || null;

export function coachInit(t) {
  return { t0: t, did: {}, at: null, since: t, okAt: null, gone: false };
}

export function coachStep(state, snap, t) {
  const st = { ...state, did: coachDid(state.did, snap) };
  if (st.gone || t - st.t0 < COACH_TIMING.delay) return { st, ev: null };
  if (st.okAt != null && t - st.okAt < COACH_TIMING.hold) return { st, ev: null };
  if (st.okAt == null && st.at && st.did[st.at]) {
    st.okAt = t;
    return { st, ev: 'ok' };
  }
  if (OPTIONAL.includes(st.at) && t - st.since > COACH_TIMING.optional) st.did[st.at] = true;
  if (st.at == null || st.did[st.at]) {
    st.at = coachNext(st.did);
    st.since = t;
    st.okAt = null;
  }
  if (st.at) return { st, ev: null };
  st.gone = true;
  return { st, ev: 'end' };
}

const COACH = { on: false, st: null, wasFirst: false };

function snapshot() {
  return {
    hand: !!P.hand,
    v: P.v || 0,
    throttle: P.throttle || 0,
    brakeIn: P.brakeIn || 0,
    wheel: P.wheel || 0,
  };
}

function markFirstDriveDone() {
  if (SIM.opt.firstDriveDone) return;
  SIM.opt.firstDriveDone = true;
  SIM.opt.introSeen = true;
  saveOpt();
}

export function coachShowing() {
  const st = COACH.on ? COACH.st : null;
  return st && st.okAt == null ? st.at : null;
}

export function coachTicked() {
  const st = COACH.on ? COACH.st : null;
  return st && st.okAt != null ? st.at : null;
}

export function coachUpdate() {
  if (!COACH.on || SIM.state !== 'drive' || AP.on) return;
  const { st, ev } = coachStep(COACH.st, snapshot(), EX.t);
  COACH.st = st;
  if (ev === 'ok') {
    uiSfx('toggle');
    busEmit('coachStep', st.at);
  } else if (ev === 'end') {
    busEmit('coachDone', { skipped: false, step: null });
    markFirstDriveDone();
    COACH.on = false;
  }
}

export function coachDriveStart(mode) {
  COACH.wasFirst = mode !== 'demo' && !SIM.opt.firstDriveDone;
  COACH.on = coachWanted({
    mode,
    done: !!SIM.opt.firstDriveDone,
    webdriver: !!navigator.webdriver,
    search: location.search,
    lessonId: SIM.lesson ? SIM.lesson.id : null,
  });
  COACH.st = COACH.on ? coachInit(EX.t) : null;
}

export function coachDriveEnd(completed = false) {
  const was = COACH.wasFirst;
  COACH.on = false;
  if (was && completed) markFirstDriveDone();
  return was;
}

export function coachBind() {
  busOn('driveStart', coachDriveStart);
  busOn('examEnd', () => {
    if (SIM.state === 'drive') coachDriveEnd();
  });
  busOn('menu', coachDriveEnd);
}
