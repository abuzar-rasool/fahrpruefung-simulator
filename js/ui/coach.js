import { escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { busEmit, busOn } from '../core/events.js';
import { EX } from '../sim/examiner.js';
import { AP } from '../sim/autopilot.js';
import { P } from '../sim/player.js';
import { INPUT } from '../input/controls.js';
import { HT } from '../input/headtrack.js';
import { uiSfx } from '../audio/uisfx.js';
import { $ } from './dom.js';
import { keyLabel, saveOpt } from './settings.js';

export const COACH_STEPS = ['hand', 'ind', 'look', 'gas', 'steer', 'brake'];
export const COACH_TIMING = { delay: 0.75, hold: 0.75, end: 3.0 };
const MOVING = 1;

const LINES = {
  hand: ['Handbremse lösen – oder einfach Gas geben', 'Release the handbrake – or just press gas'],
  handManual: ['Fuß auf die Bremse, Handbremse lösen', 'Foot on the brake, release the handbrake'],
  gas: ['Frei? Gas geben und losfahren', 'All clear? Accelerate and pull away'],
  steer: ['Sanft lenken', 'Steer gently'],
  brake: ['Sanft bremsen', 'Brake gently'],
  ind: ['Links blinken zum Anfahren', 'Signal left to pull out'],
  look: ['Schulterblick links (nimmt Spiegel mit)', 'Left shoulder check (includes mirror)'],
  lookHead: [
    'Kopf drehen: Spiegel, dann links über die Schulter',
    'Turn your head: mirror, then over your left shoulder',
  ],
  end: ['Du hast es drauf.', 'You’ve got it.'],
  endSub: ['Ab jetzt fährst du allein.', 'From now on you drive on your own.'],
};
const ACTS = {
  hand: ['hand', 'gas'],
  handManual: ['brake', 'hand'],
  gas: ['gas'],
  steer: ['left', 'right'],
  brake: ['brake'],
  ind: ['indL'],
  look: ['shL'],
  lookHead: ['mirror', 'shL'],
};
const PAD = {
  hand: 'A',
  gas: 'RT',
  brake: 'LT',
  left: 'L-Stick',
  right: 'L-Stick',
  indL: 'LB',
  indR: 'RB',
  mirror: 'B',
  shL: 'D-Pad ◀',
  shR: 'D-Pad ▶',
};
const WHEEL = {
  hand: 'B1',
  gas: ['Gaspedal', 'Gas pedal'],
  brake: ['Bremspedal', 'Brake pedal'],
  left: ['Lenkrad', 'Wheel'],
  right: ['Lenkrad', 'Wheel'],
  indL: 'B6',
  indR: 'B5',
  mirror: 'B2',
  shL: 'B8',
  shR: 'B7',
};
const TOUCH = {
  hand: '(P)',
  gas: 'Gas',
  brake: ['Bremse', 'Brake'],
  left: ['Lenkrad', 'Wheel'],
  right: ['Lenkrad', 'Wheel'],
  indL: '◀',
  indR: '▶',
  mirror: ['Spiegel', 'Mirror'],
  shL: ['◀ Schulter', '◀ Shoulder'],
  shR: ['Schulter ▶', 'Shoulder ▶'],
};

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
  if (snap.ind) next.ind = true;
  if (snap.mirror) next.mirror = true;
  if (snap.shoulder) next.shoulder = true;
  if (next.mirror && next.shoulder) next.look = true;
  return next;
}

export const coachNext = (did) => COACH_STEPS.find((id) => !did[id]) || null;

export function coachInit(t) {
  return { t0: t, did: {}, at: null, okAt: null, endAt: null, gone: false };
}

export function coachStep(state, snap, t) {
  const st = { ...state, did: coachDid(state.did, snap) };
  if (st.gone) return { st, ev: null };
  if (st.endAt != null) {
    st.gone = t - st.endAt >= COACH_TIMING.end;
    return { st, ev: null };
  }
  if (t - st.t0 < COACH_TIMING.delay) return { st, ev: null };
  if (st.okAt != null) {
    if (t - st.okAt < COACH_TIMING.hold) return { st, ev: null };
    st.okAt = null;
    st.at = coachNext(st.did);
  } else if (st.at == null) st.at = coachNext(st.did);
  if (st.at == null) {
    st.endAt = t;
    return { st, ev: 'end' };
  }
  if (st.did[st.at]) {
    st.okAt = t;
    return { st, ev: 'ok' };
  }
  return { st, ev: null };
}

const COACH = {
  on: false,
  st: null,
  wasFirst: false,
  mirror: false,
  shoulder: false,
  keyT: 0,
  padT: 0,
  kind: 'keys',
  frame: 0,
  el: null,
  mainKey: '',
  fadeT: 0,
};

const bi = (de, en) => '<span class="de">' + de + '</span><span class="en">' + en + '</span>';

function snapshot() {
  return {
    hand: !!P.hand,
    v: P.v || 0,
    throttle: P.throttle || 0,
    brakeIn: P.brakeIn || 0,
    wheel: P.wheel || 0,
    ind: P.ind || 0,
    mirror: COACH.mirror,
    shoulder: COACH.shoulder,
  };
}

function padActive() {
  const st = INPUT.pad;
  if (!st || !navigator.getGamepads) return false;
  const pad = [...navigator.getGamepads()].find((g) => g && g.id === st.id);
  if (!pad) return false;
  if (pad.buttons.some((b) => b && (b.pressed || b.value > 0.2))) return true;
  const rest = st.rest || [];
  return pad.axes.some((a, i) => Math.abs(a - (st.wheel ? rest[i] || 0 : 0)) > (st.wheel ? 0.05 : 0.3));
}

function inputKind() {
  if (document.documentElement.classList.contains('touch')) return 'touch';
  if (INPUT.pad && COACH.padT > COACH.keyT) return INPUT.pad.wheel ? 'wheel' : 'pad';
  return 'keys';
}

function label(act, kind) {
  const headOnly = !INPUT.lookKeys && (act === 'mirror' || act === 'shL' || act === 'shR');
  const set = headOnly || kind === 'touch' ? TOUCH : kind === 'pad' ? PAD : kind === 'wheel' ? WHEEL : null;
  const fixed = set && !(kind === 'wheel' && P.manual && (act === 'indL' || act === 'indR')) ? set[act] : null;
  if (Array.isArray(fixed)) return bi(escHtml(fixed[0]), escHtml(fixed[1]));
  if (fixed) return escHtml(fixed);
  const code = INPUT.map[act].find((c) => !/^(Pad|Touch):/.test(c));
  return code ? escHtml(keyLabel(code)) : '';
}

function keysHtml(step, kind, did, head) {
  const seen = new Set();
  const out = [];
  const acts = step === 'hand' && P.manual ? ACTS.handManual : step === 'look' && head ? ACTS.lookHead : ACTS[step];
  for (const act of acts) {
    const text = label(act, kind);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const got = step === 'look' && ((act === 'mirror' && did.mirror) || (act !== 'mirror' && did.shoulder));
    out.push('<kbd' + (got ? ' class="got"' : '') + '>' + text + '</kbd>');
  }
  return out.join('');
}

function coachEl() {
  if (COACH.el && COACH.el.isConnected) return COACH.el;
  const el = document.createElement('div');
  el.id = 'coach';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  el.innerHTML =
    '<div class="cProg" aria-hidden="true">' +
    COACH_STEPS.map((id) => '<i data-step="' + id + '"></i>').join('') +
    '</div><div class="cRow"><span class="cIc" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.4l3 3 6-6.4"/></svg></span><div class="cMain"></div><button type="button" class="cSkip" data-sfx="back">' +
    bi('Tipps aus', 'Skip tips') +
    '</button></div>';
  el.querySelector('.cSkip').addEventListener('click', (ev) => {
    if (ev.currentTarget instanceof HTMLElement) ev.currentTarget.blur();
    coachSkip();
  });
  $('drive').appendChild(el);
  COACH.el = el;
  return el;
}

function coachShow(on) {
  const el = coachEl();
  clearTimeout(COACH.fadeT);
  $('drive').classList.toggle('coaching', on);
  if (on) {
    el.classList.remove('out', 'end', 'ok');
    el.hidden = false;
    COACH.mainKey = '';
    return;
  }
  if (el.hidden) return;
  el.classList.add('out');
  COACH.fadeT = setTimeout(() => {
    el.hidden = true;
    el.classList.remove('out');
  }, 420);
}

function coachRender() {
  const el = coachEl();
  const st = COACH.st;
  const ending = st.endAt != null;
  const at = ending ? 'end' : st.at;
  if (!at) return;
  if (el.hidden) coachShow(true);
  for (const seg of el.querySelectorAll('.cProg i'))
    seg.classList.toggle('on', ending || !!st.did[seg.getAttribute('data-step')]);
  el.classList.toggle('ok', st.okAt != null || ending);
  el.classList.toggle('end', ending);
  const head = !!(SIM.opt.cam && HT.on) || !INPUT.lookKeys;
  const key = [at, COACH.kind, head, !!P.manual, !!st.did.mirror, !!st.did.shoulder].join('|');
  if (key === COACH.mainKey) return;
  const fresh = COACH.mainKey.split('|')[0] !== at;
  COACH.mainKey = key;
  const main = el.querySelector('.cMain');
  const line = ending
    ? LINES.end
    : at === 'look' && head
      ? LINES.lookHead
      : at === 'hand' && P.manual
        ? LINES.handManual
        : LINES[at];
  main.innerHTML =
    '<p class="cTxt">' +
    bi(line[0], line[1]) +
    (ending ? '<small>' + bi(LINES.endSub[0], LINES.endSub[1]) + '</small>' : '') +
    '</p>' +
    (ending ? '' : '<span class="cKeys">' + keysHtml(at, COACH.kind, st.did, head) + '</span>');
  if (fresh) {
    main.classList.remove('in');
    void main.offsetWidth;
    main.classList.add('in');
  }
}

function markFirstDriveDone() {
  if (SIM.opt.firstDriveDone) return;
  SIM.opt.firstDriveDone = true;
  SIM.opt.introSeen = true;
  saveOpt();
}

function coachStop() {
  COACH.on = false;
  if (COACH.el) coachShow(false);
}

export function coachSkip() {
  if (!COACH.on) return;
  busEmit('coachDone', { skipped: true, step: COACH.st && COACH.st.at });
  markFirstDriveDone();
  coachStop();
}

export function coachShowing() {
  const st = COACH.on ? COACH.st : null;
  return st && st.endAt == null && st.okAt == null ? st.at : null;
}

export function coachUpdate() {
  if (!COACH.on || SIM.state !== 'drive' || AP.on) return;
  if (++COACH.frame % 10 === 0) {
    if (padActive()) COACH.padT = performance.now();
    COACH.kind = inputKind();
  }
  const before = COACH.st.at;
  const { st, ev } = coachStep(COACH.st, snapshot(), EX.t);
  COACH.st = st;
  if (ev === 'ok') {
    uiSfx('toggle');
    busEmit('coachStep', before || st.at);
  } else if (ev === 'end') {
    uiSfx('reveal');
    busEmit('coachDone', { skipped: false, step: null });
    markFirstDriveDone();
  }
  if (st.gone) {
    coachStop();
    return;
  }
  coachRender();
}

export function coachDriveStart(mode) {
  COACH.wasFirst = mode !== 'demo' && !SIM.opt.firstDriveDone;
  COACH.mirror = false;
  COACH.shoulder = false;
  COACH.frame = 0;
  COACH.kind = inputKind();
  COACH.on = coachWanted({
    mode,
    done: !!SIM.opt.firstDriveDone,
    webdriver: !!navigator.webdriver,
    search: location.search,
    lessonId: SIM.lesson ? SIM.lesson.id : null,
  });
  COACH.st = COACH.on ? coachInit(EX.t) : null;
  if (COACH.el) {
    clearTimeout(COACH.fadeT);
    COACH.el.hidden = true;
    COACH.el.classList.remove('out');
  }
  if ($('drive')) $('drive').classList.remove('coaching');
}

export function coachDriveEnd(completed = false) {
  const was = COACH.wasFirst;
  if (COACH.on) coachStop();
  if (was && completed) markFirstDriveDone();
  return was;
}

function coachLook(ev) {
  const e = ev.detail;
  if (!COACH.on || !e || e.src === 'auto') return;
  if (e.kind === 'mirror') COACH.mirror = true;
  else if (e.kind === 'shoulder') {
    COACH.shoulder = true;
    if (e.src === 'key' || e.src === 'pad') COACH.mirror = true;
  }
}

export function coachBind() {
  busOn('driveStart', coachDriveStart);
  busOn('examEnd', () => {
    if (SIM.state === 'drive') coachDriveEnd();
  });
  busOn('menu', coachDriveEnd);
  window.addEventListener('fahrsim:look', coachLook);
  window.addEventListener(
    'keydown',
    () => {
      COACH.keyT = performance.now();
    },
    true,
  );
}
