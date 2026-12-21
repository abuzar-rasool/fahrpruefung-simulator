import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { ACTIONS, INPUT } from '../input/controls.js';
import { HT } from '../input/headtrack.js';
import { discoverSpots } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { $, bi } from './dom.js';
import { keyLabel } from './settings.js';

export const LESSON_RUN = {
  lesson: null,
  runId: 0,
  timer: null,
  phase: 'start',
  dist0: 0,
  moved: false,
  steerL: false,
  steerR: false,
  steerT: 0,
  indL: false,
  indR: false,
  brakeEntered: false,
  stopHold: 0,
  stopped: false,
  sawInd: false,
  sawLook: false,
  done: false,
  pct: 0,
};

let bound = false;

function actKeyList(act) {
  const seen = new Set();
  const out = [];
  for (const code of INPUT.map[act] || ACTIONS.find((a) => a.id === act)?.keys || []) {
    if (/^(Pad|Touch):/.test(code)) continue;
    const lbl = keyLabel(code);
    if (lbl && !seen.has(lbl)) {
      seen.add(lbl);
      out.push(lbl);
    }
  }
  return out.slice(0, 2);
}

const actKeys = (act) => actKeyList(act).join(' / ');
const kbdHtml = (act, fallback) => {
  const keys = actKeyList(act);
  const list = keys.length ? keys : fallback;
  return list.map((k) => '<kbd>' + escHtml(k) + '</kbd>').join(' / ');
};

export const withKeys = (text) => String(text || '').replace(/\{(\w+)\}/g, (m, act) => actKeys(act) || m);

export function lessonSpotFor(lesson, map = MAP, start = START) {
  const spots = discoverSpots(map, start);
  if (!spots.length) return null;
  const pick =
    spots.find((s) => s.id === lesson.spot) ||
    spots.find((s) => s.id === lesson.fallbackSpot) ||
    spots.find((s) => s.id === 'straight') ||
    spots.find((s) => s.id === 'zone30') ||
    spots[0];
  if (!pick) return null;
  const parked = lesson.id === 'pull-out';
  return {
    ...pick,
    parked,
    hold: lesson.id === 'first-drive',
    introDe: lesson.goalDe,
    introEn: lesson.goalEn,
    icon: lesson.icon,
  };
}

export function lessonStart(lesson, exDist = 0) {
  if (!bound && typeof window !== 'undefined') {
    bound = true;
    window.addEventListener('fahrsim:look', (ev) => {
      const detail = ev instanceof CustomEvent ? ev.detail : null;
      if (!LESSON_RUN.lesson || !detail || detail.src === 'auto') return;
      if (detail.kind === 'shoulder' || detail.kind === 'mirror') LESSON_RUN.sawLook = true;
    });
  }
  if (LESSON_RUN.timer) {
    clearTimeout(LESSON_RUN.timer);
    LESSON_RUN.timer = null;
  }
  LESSON_RUN.runId += 1;
  LESSON_RUN.lesson = lesson || null;
  LESSON_RUN.phase = 'start';
  LESSON_RUN.dist0 = exDist;
  LESSON_RUN.moved = false;
  LESSON_RUN.steerL = false;
  LESSON_RUN.steerR = false;
  LESSON_RUN.steerT = 0;
  LESSON_RUN.indL = false;
  LESSON_RUN.indR = false;
  LESSON_RUN.brakeEntered = false;
  LESSON_RUN.stopHold = 0;
  LESSON_RUN.stopped = false;
  LESSON_RUN.sawInd = false;
  LESSON_RUN.sawLook = false;
  LESSON_RUN.done = false;
  LESSON_RUN.pct = 0;
  SIM.lesson = lesson || null;
  renderLessonBar();
}

export function lessonClear() {
  if (LESSON_RUN.timer) {
    clearTimeout(LESSON_RUN.timer);
    LESSON_RUN.timer = null;
  }
  LESSON_RUN.runId += 1;
  LESSON_RUN.lesson = null;
  LESSON_RUN.done = false;
  LESSON_RUN.pct = 0;
  SIM.lesson = null;
  const bar = typeof document !== 'undefined' ? $('lessonBar') : null;
  if (bar) bar.hidden = true;
}

export function lessonById(id) {
  return LESSON_BY_ID[id] || null;
}

const OB_STEP_NUM = { start: 1, steer: 2, ind: 3, look: 4, brake: 5, done: 5 };

function goalLine(l) {
  const gas = kbdHtml('gas', ['↑', 'W']);
  const brake = kbdHtml('brake', ['↓', 'S']);
  const left = kbdHtml('left', ['←', 'A']);
  const right = kbdHtml('right', ['→', 'D']);
  const indL = kbdHtml('indL', ['Q']);
  const indR = kbdHtml('indR', ['E']);
  const shL = kbdHtml('shL', ['Z']);
  const shR = kbdHtml('shR', ['X']);
  const mir = kbdHtml('mirror', ['M']);
  const hand = kbdHtml('hand', ['Space']);
  const usingCam = Boolean(SIM.opt.cam && (HT.on || !INPUT.lookKeys));
  if (l.onboarding) {
    if (LESSON_RUN.phase === 'start') {
      if (SIM.opt.trans === 'manual')
        return [
          'Handbremse lösen ' + hand + ' und sanft Gas geben ' + gas,
          'Release handbrake ' + hand + ' and press gas gently ' + gas,
        ];
      return [
        'Sanft Gas geben ' + gas + '<span class="lbSub">Die Handbremse löst sich automatisch.</span>',
        'Press gas gently ' + gas + '<span class="lbSub">The handbrake releases automatically.</span>',
      ];
    }
    if (LESSON_RUN.phase === 'steer')
      return [
        'Sanft nach links ' + left + ' und rechts ' + right + ' lenken',
        'Steer gently left ' + left + ' and right ' + right,
      ];
    if (LESSON_RUN.phase === 'ind') {
      const doneL = LESSON_RUN.indL ? '<span class="lbOk">✓</span> ' : '';
      const doneR = LESSON_RUN.indR ? '<span class="lbOk">✓</span> ' : '';
      return [
        'Blinker testen: ' + doneL + 'links ' + indL + ' &amp; ' + doneR + 'rechts ' + indR,
        'Try blinkers: ' + doneL + 'left ' + indL + ' &amp; ' + doneR + 'right ' + indR,
      ];
    }
    if (LESSON_RUN.phase === 'look') {
      if (usingCam)
        return [
          'Kopf kurz nach links oder rechts drehen<span class="lbSub">Spiegel &amp; Schulterblick per Kamera</span>',
          'Turn your head left or right<span class="lbSub">Mirror &amp; shoulder check via camera</span>',
        ];
      return [
        'Schulterblick prüfen: ' +
          shL +
          ' links oder ' +
          shR +
          ' rechts<span class="lbSub">Spiegelblick: ' +
          mir +
          ' (ohne Kamera per Tastatur)</span>',
        'Check blind spots: ' +
          shL +
          ' left or ' +
          shR +
          ' right<span class="lbSub">Mirror check: ' +
          mir +
          ' (keyboard mode without camera)</span>',
      ];
    }
    if (LESSON_RUN.phase === 'brake')
      return ['Jetzt sanft bis zum Stillstand bremsen ' + brake, 'Now brake smoothly to a full stop ' + brake];
    return ['Alles getestet – bereit für die Prüfung!', 'All controls tested — ready for mock test prep!'];
  }
  if (l.needStop) {
    if (LESSON_RUN.phase === 'start') return ['Sanft Gas geben ' + gas, 'Press gas gently ' + gas];
    if (LESSON_RUN.phase === 'drive') {
      if (LESSON_RUN.stopHold > 0.3) return ['Noch ein kleines Stück fahren ' + gas, 'Drive a little further ' + gas];
      return ['Kurz geradeaus fahren', 'Drive straight for a moment'];
    }
    if (LESSON_RUN.phase === 'brake')
      return ['Jetzt sanft bis zum Stillstand bremsen ' + brake, 'Now brake smoothly to a stop ' + brake];
    return ['Geschafft!', 'Well done!'];
  }
  if (l.needInd && !LESSON_RUN.sawInd) return ['Erst links blinken ' + indL, 'First signal left ' + indL];
  if (l.needLook && !LESSON_RUN.sawLook) {
    if (usingCam) return ['Schulterblick links mit dem Kopf', 'Left shoulder check with your head'];
    return ['Schulterblick links ' + shL, 'Left shoulder check ' + shL];
  }
  return [escHtml(l.goalDe), escHtml(l.goalEn)];
}

function renderLessonBar() {
  const bar = typeof document !== 'undefined' ? $('lessonBar') : null;
  if (!bar) return;
  const l = LESSON_RUN.lesson;
  if (!l || SIM.state !== 'drive') {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const line = goalLine(l);
  const title = $('lessonBarTitle');
  const goal = $('lessonBarGoal');
  const fill = $('lessonBarFill');
  const n = OB_STEP_NUM[LESSON_RUN.phase] || 1;
  const usingCam = Boolean(SIM.opt.cam && (HT.on || !INPUT.lookKeys));
  const titleDe = l.onboarding
    ? l.shortDe + ' · Schritt ' + n + ' / 5 · ' + (usingCam ? 'Kamera' : 'Tastatur')
    : l.shortDe;
  const titleEn = l.onboarding
    ? l.shortEn + ' · Step ' + n + ' / 5 · ' + (usingCam ? 'Camera' : 'Keyboard')
    : l.shortEn;
  if (title) title.innerHTML = bi(titleDe, titleEn);
  if (goal) goal.innerHTML = bi(line[0], line[1]);
  if (fill) fill.style.transform = 'scaleX(' + Math.max(0.05, Math.min(1, LESSON_RUN.pct)).toFixed(3) + ')';
}

export function lessonTick(P, EX, dt, onComplete) {
  const l = LESSON_RUN.lesson;
  if (!l || LESSON_RUN.done || SIM.state !== 'drive') return;
  const stepDt = dt || 1 / 60;
  const dist = Math.max(0, (EX.dist || 0) - LESSON_RUN.dist0);
  if ((P.throttle > 0.08 || !P.hand) && P.v > 0.6) LESSON_RUN.moved = true;
  if (P.ind < 0) {
    LESSON_RUN.sawInd = true;
    LESSON_RUN.indL = true;
  }
  if (P.ind > 0) LESSON_RUN.indR = true;
  if (P.v < 0.25) LESSON_RUN.stopHold += stepDt;
  else LESSON_RUN.stopHold = 0;

  let pct = Math.min(1, dist / Math.max(1, l.minDist));
  let ready;
  const prevPhase = LESSON_RUN.phase;
  if (l.onboarding) {
    const wheel = P.wheel || 0;
    if (LESSON_RUN.phase === 'start' && P.v > 1.2) LESSON_RUN.phase = 'steer';
    if (LESSON_RUN.phase === 'steer') {
      if (wheel < -0.15) LESSON_RUN.steerL = true;
      if (wheel > 0.15) LESSON_RUN.steerR = true;
      if (Math.abs(wheel) > 0.12 && P.v > 0.8) LESSON_RUN.steerT += stepDt;
      if ((LESSON_RUN.steerL && LESSON_RUN.steerR) || LESSON_RUN.steerT >= 1.2) LESSON_RUN.phase = 'ind';
    }
    if (LESSON_RUN.phase === 'ind' && LESSON_RUN.indL && LESSON_RUN.indR) LESSON_RUN.phase = 'look';
    if (LESSON_RUN.phase === 'look' && LESSON_RUN.sawLook) {
      LESSON_RUN.phase = 'brake';
      LESSON_RUN.brakeEntered = true;
    }
    if (LESSON_RUN.phase === 'brake' && P.v < 0.28 && (P.brakeIn > 0.05 || LESSON_RUN.stopHold >= 0.45)) {
      LESSON_RUN.stopped = true;
      LESSON_RUN.phase = 'done';
    }
    if (LESSON_RUN.phase !== prevPhase && LESSON_RUN.phase !== 'done') uiSfx('toggle');
    const weights = { start: 0.12, steer: 0.32, ind: 0.54, look: 0.76, brake: 0.9, done: 1 };
    pct = weights[LESSON_RUN.phase] || 0.12;
    ready = LESSON_RUN.stopped;
  } else if (l.needStop) {
    const brakeAt = l.brakeAt || l.minDist;
    if (LESSON_RUN.phase === 'start' && LESSON_RUN.moved) LESSON_RUN.phase = 'drive';
    if (LESSON_RUN.phase === 'drive' && dist >= brakeAt) {
      LESSON_RUN.phase = 'brake';
      LESSON_RUN.brakeEntered = true;
    }
    if (LESSON_RUN.phase === 'brake' && P.v < 0.28 && (P.brakeIn > 0.05 || LESSON_RUN.stopHold >= 0.45)) {
      LESSON_RUN.stopped = true;
      LESSON_RUN.phase = 'done';
    }
    pct = LESSON_RUN.stopped ? 1 : LESSON_RUN.brakeEntered ? 0.85 : Math.min(0.8, (dist / Math.max(1, brakeAt)) * 0.8);
    ready = LESSON_RUN.stopped;
  } else {
    if (l.needInd || l.needLook) {
      const checks = (LESSON_RUN.sawInd ? 0.2 : 0) + (LESSON_RUN.sawLook ? 0.2 : 0);
      pct = Math.min(1, checks + Math.min(1, dist / Math.max(1, l.minDist)) * 0.6);
    }
    ready = dist >= l.minDist && (!l.needInd || LESSON_RUN.sawInd) && (!l.needLook || LESSON_RUN.sawLook);
  }
  LESSON_RUN.pct = pct;
  renderLessonBar();
  if (ready) {
    LESSON_RUN.done = true;
    LESSON_RUN.pct = 1;
    renderLessonBar();
    uiSfx('reveal');
    const id = LESSON_RUN.runId;
    if (onComplete) {
      LESSON_RUN.timer = setTimeout(() => {
        LESSON_RUN.timer = null;
        if (SIM.state !== 'drive' || LESSON_RUN.runId !== id || LESSON_RUN.lesson !== l) return;
        onComplete(l);
      }, 900);
    }
  }
}
