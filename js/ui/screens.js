import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { EX, exSummary } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { placeText, whereabouts } from '../core/whereabouts.js';
import { busEmit, busOn } from '../core/events.js';
import { isOnboardingDone, loadProgress, saveProgress } from '../core/learning.js';
import { bindUiSounds, uiAudioUnlock, uiMusic, uiSfx } from '../audio/uisfx.js';
import { $, $$, $1, bi, biPair, isEn, pick } from './dom.js';
import { camNoteRender, fillKeys, remapCancel, renderKeys, saveOpt } from './settings.js';
import { JUDGE_RULE, JUDGE_TITLE, NB, clockText, countText } from './verdict.js';
import { obOpen } from './onboard.js';
import { cameraAsked, cameraKnown, lookForCamera } from './camera-offer.js';
import { keepSeedOnce, routeMeta } from './seedui.js';
import { KEPT_NAME, driveName } from './modes.js';
import { bindHome, refreshHome } from './home.js';
import { bindFullscreen } from './fullscreen.js';
import { mountIcons } from './icons.js';
import { bindPractice, closePractice, openPractice } from './practice-list.js';
import { bindStart, closeStart, driveFrom, openStart, startWithHints } from './start-screen.js';
import { APP } from './actions.js';
import { testFromHere } from './test-here.js';
import { bindStreetWait } from './street-wait.js';
import { bindLastStop } from './last-stop.js';
import { roundState } from './again.js';
import { LAYERS, bindDialogs, focusables, openDialog, syncDialogs } from './dialog.js';

const SUBS = ['settings', 'help', 'start', 'freeSpot'];
const BOOT_FADE_MS = 650;
const root = () => document.documentElement;

let subFrom = 'menu';
let subOpener = null;

function menuOpen() {
  return SIM.state === 'menu' && !$('menu').hidden;
}
function listScreen() {
  if (menuOpen()) return 'menu';
  if (SIM.state === 'pause' && !$('pause').hidden) return 'pause';
  return '';
}
function subOpen() {
  return SUBS.find((id) => !$(id).hidden);
}
function menuItems() {
  const id = listScreen();
  if (!id) return [];
  return $$('#' + id + ' .mList button, #' + id + ' .mLinks button').filter(
    (b) => !b.hidden && b.offsetParent !== null,
  );
}
export function focusMenu() {
  syncDialogs();
  if (
    !listScreen() ||
    root().classList.contains('booting') ||
    root().classList.contains('consent-open') ||
    !$('ob').hidden
  )
    return;
  const first = menuItems()[0];
  if (first) first.focus({ preventScroll: true });
}
function focusMenuSoon() {
  requestAnimationFrame(() => {
    if (menuOpen()) focusMenu();
    else syncDialogs();
  });
}
function openSub(id) {
  subFrom = SIM.state === 'pause' ? 'pause' : 'menu';
  subOpener = document.activeElement;
  $('bCal').hidden = subFrom === 'pause';
  uiSfx('whoosh');
  $(id).scrollTop = 0;
  openDialog($(id));
  const list = focusables($(id));
  const first = list.find((el) => el.matches('[aria-selected="true"], [aria-checked="true"]')) || list[0];
  if (first) first.focus({ preventScroll: true });
  $(subFrom).hidden = true;
  busEmit('screenOpened', id);
}
function closeSub() {
  if (!subOpen()) return;
  if (!$('start').hidden || !$('freeSpot').hidden) {
    leavePicker();
    return;
  }
  remapCancel();
  for (const s of SUBS) $(s).hidden = true;
  $(subFrom === 'pause' && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
  focusMenu();
  if (subOpener instanceof HTMLElement && subOpener.getClientRects().length) subOpener.focus({ preventScroll: true });
}
function leavePicker() {
  if (!$('freeSpot').hidden) closePractice();
  else if (!closeStart()) return;
  syncDialogs();
  if (!document.activeElement?.closest('#menu, #pause')) focusMenu();
}
function leaveSubFor(open) {
  for (const s of SUBS) $(s).hidden = true;
  open();
}

function pickTab(name) {
  remapCancel();
  for (const tab of $$('#settings [role="tab"]')) {
    const on = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  for (const panel of $$('#settings .panel')) panel.hidden = panel.dataset.panel !== name;
  $1('#settings .setPanel').scrollTop = 0;
}

function bindTabs() {
  const tabs = $$('#settings [role="tab"]');
  for (const tab of tabs) tab.addEventListener('click', () => pickTab(tab.dataset.tab));
  $1('#settings .tabs').addEventListener('keydown', (ev) => {
    const at = tabs.indexOf(document.activeElement);
    const last = tabs.length - 1;
    const to = {
      ArrowDown: at === last ? 0 : at + 1,
      ArrowRight: at === last ? 0 : at + 1,
      ArrowUp: at ? at - 1 : last,
      ArrowLeft: at ? at - 1 : last,
      Home: 0,
      End: last,
    }[ev.key];
    if (at < 0 || to === undefined) return;
    ev.preventDefault();
    pickTab(tabs[to].dataset.tab);
    tabs[to].focus();
    uiSfx('hover');
  });
}

const LIST_STEP = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
function revealFocus() {
  const shown = root().classList.contains('keyFocus');
  root().classList.add('keyFocus');
  return shown;
}

function bindKeys() {
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const wasShown = revealFocus();
      if (SIM.remap || root().classList.contains('booting')) return;
      if (ev.key === 'Escape' && subOpen()) {
        ev.stopPropagation();
        uiSfx('back');
        closeSub();
        return;
      }
      if (!listScreen() || !(ev.key in LIST_STEP)) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      const items = menuItems();
      if (!items.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      const i = items.indexOf(document.activeElement);
      const step = wasShown ? LIST_STEP[ev.key] : 0;
      items[i < 0 ? 0 : (i + step + items.length) % items.length].focus();
    },
    true,
  );
}

function applyLangText() {
  const en = isEn();
  for (const el of $$('[data-de]')) el.textContent = en ? el.dataset.en : el.dataset.de;
  for (const el of $$('[title*=" · "], [data-bi-title]')) {
    if (el.dataset.biTitle == null) el.dataset.biTitle = el.title;
    el.title = pick(el.dataset.biTitle);
  }
  for (const el of $$('[aria-label*=" · "], [data-bi-aria]')) {
    if (el.dataset.biAria == null) el.dataset.biAria = el.getAttribute('aria-label') || '';
    el.setAttribute('aria-label', pick(el.dataset.biAria));
  }
  root().lang = en ? 'en' : 'de';
  for (const b of $$('[data-lang-pick]')) b.setAttribute('aria-pressed', String(b.dataset.langPick === root().lang));
}
function setLang(v) {
  if (v !== 'de' && v !== 'en') return;
  SIM.opt.lang = v;
  document.body.className = 'lang-' + v;
  root().dataset.lang = v;
  if ($('oLang')) $('oLang').value = v;
  applyLangText();
  saveOpt();
  busEmit('settingChanged', 'lang', v);
}

const recommendCamera = () => lookForCamera().then(refreshHome);
async function askForCamera() {
  await cameraKnown();
  const { classList } = root();
  if (!menuOpen() || classList.contains('booting') || classList.contains('consent-open')) return;
  if (cameraAsked() && isOnboardingDone(loadProgress())) obOpen({ first: true });
}

function reloadStaleReturn() {
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted && root().classList.contains('booting')) location.reload();
  });
}

function bindBoot() {
  const boot = $('boot');
  if (!boot) return;
  const html = root();
  if (html.classList.contains('boot-skip')) {
    boot.hidden = true;
    html.classList.remove('booting');
    setTimeout(() => busEmit('bootDone', { quick: true, skip: true }), 0);
    return;
  }
  const ready = () => {
    if (!html.classList.contains('booting')) return;
    uiAudioUnlock();
    boot.classList.add('out');
    html.classList.remove('booting');
    setTimeout(() => {
      boot.hidden = true;
    }, BOOT_FADE_MS);
    uiSfx('reveal');
    busEmit('bootDone', { quick: html.classList.contains('boot-quick'), skip: false });
    if (menuOpen() && $('ob').hidden) uiMusic(true);
    focusMenu();
  };
  window.addEventListener('glowlane:ready', ready);
  if (html.dataset.boot === 'ready') ready();
  window.addEventListener('glowlane:lang', (ev) => setLang(ev instanceof CustomEvent ? ev.detail : ''));
}

function hintsShown() {
  const progress = loadProgress();
  if (progress.hintsFirst) saveProgress({ ...progress, hintsFirst: false });
}

function bindProgress() {
  busOn('driveStart', (mode) => {
    uiMusic(false);
    SIM.opt.lastMode = mode;
    saveOpt();
    if (mode === 'exam' || mode === 'train') hintsShown();
  });
  busOn('reportViewed', (r) => {
    uiSfx(r.verdict === 'pass' ? 'pass' : r.verdict === 'fail' ? 'fail' : 'select');
  });
  busOn('menu', () => {
    for (const s of SUBS) $(s).hidden = true;
    refreshHome();
    recommendCamera();
    if (!root().classList.contains('booting') && $('ob').hidden) uiMusic(true);
    focusMenuSoon();
    askForCamera();
  });
  busOn('pause', (on) => {
    uiSfx(on ? 'whoosh' : 'back');
    if (on) pauseFill();
    else for (const s of SUBS) $(s).hidden = true;
  });
  busOn('settingChanged', (k) => {
    if (k === 'cam') refreshHome();
    if (k !== 'lang') return;
    applyLangText();
    refreshHome();
    renderKeys();
    camNoteRender();
  });
  busOn('cameraSetup', () => leaveSubFor(obOpen));
  busOn('consentDone', () => {
    refreshHome();
    focusMenuSoon();
    askForCamera();
  });
  busOn('bootDone', askForCamera);
}

function pauseFaults(practice) {
  const hidden = practice ? SIM.opt.fb === 'off' : !SIM.opt.exFb;
  if (hidden) return ['Fehler zeigen wir am Ende.', 'We show faults at the end.'];
  const s = exSummary();
  if (!s.light && !s.severe && !s.fatal) return ['Bisher keine Fehler', 'No faults so far'];
  return countText(s.severe + s.fatal, s.light);
}

const OTHER_START = ['Woanders starten', 'Start somewhere else'];
const OTHER_EXERCISE = ['Andere Übung wählen', 'Choose another exercise'];

export function otherDrive({ mode, lesson, freeSpot } = SIM) {
  if (mode === 'demo') return '';
  if (mode !== 'free') return 'exam';
  if (lesson) return lesson.onboarding ? 'roam' : 'practice';
  return !freeSpot || freeSpot.roam ? 'roam' : 'practice';
}

function pauseFill() {
  const practice = SIM.mode === 'train' || SIM.mode === 'free';
  const name = EX.test ? KEPT_NAME : driveName(SIM);
  const street = placeText(whereabouts(P.e, P.es));
  const place = (street[0] ? street : routeMeta().place).map(escHtml);
  const time = clockText(EX.t) + NB;
  $('pMode').innerHTML = bi(
    [name[0], time + 'Min', place[0]].join(' · '),
    [name[1], time + 'min', place[1]].join(' · '),
  );
  const faults = pauseFaults(practice);
  $('pFaults').innerHTML = bi(faults[0], faults[1]);
  $('pFaults').hidden = SIM.mode === 'demo';
  $('bPauseRestart').hidden = !practice || !!EX.test;
  const other = otherDrive();
  $('bPauseSpot').hidden = !other;
  if (other) $('pauseSpotT').innerHTML = biPair(other === 'practice' ? OTHER_EXERCISE : OTHER_START);
  $('bEnd').hidden = SIM.mode === 'demo';
  $('bEndNote').hidden = SIM.mode !== 'exam' || EX.phase === 'done';
  fillKeys();
}

const PAD_LAYERS = [...LAYERS, 'menu'];
const PAD_BUTTONS = { up: 12, down: 13, left: 14, right: 15, ok: 0, back: 1, pause: 8, test: 2 };
const pad = { was: {}, repeatAt: 0 };

function padLayer() {
  return PAD_LAYERS.map((id) => $(id)).find((el) => el && !el.hidden && el.getClientRects().length);
}
function padMove(step) {
  const layer = padLayer();
  if (!layer) return;
  const list = focusables(layer);
  if (!list.length) return;
  const active = document.activeElement;
  const i = list.findIndex((el) => el === active);
  const move = revealFocus() ? step : 0;
  const next = list[i < 0 ? 0 : (i + move + list.length) % list.length];
  next.focus({ preventScroll: true });
  uiSfx('hover');
}
function padPress(name, pressed, now) {
  const was = pad.was[name];
  pad.was[name] = pressed;
  if (!pressed) return false;
  if (!was) {
    pad.repeatAt = now + 420;
    return true;
  }
  if ((name === 'up' || name === 'down') && now > pad.repeatAt) {
    pad.repeatAt = now + 140;
    return true;
  }
  return false;
}
function padPoll(now) {
  requestAnimationFrame(padPoll);
  if (!navigator.getGamepads) return;
  const gp = [...navigator.getGamepads()].find((g) => g && g.connected && g.mapping === 'standard');
  if (!gp) return;
  const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
  if (
    padPress('pause', btn(PAD_BUTTONS.pause), now) &&
    (SIM.state === 'drive' || (SIM.state === 'pause' && !subOpen()))
  ) {
    revealFocus();
    APP.togglePause();
  }
  const test = padPress('test', btn(PAD_BUTTONS.test), now);
  if (SIM.state === 'drive') {
    if (test) testFromHere();
    return;
  }
  const stickY = gp.axes[1] || 0;
  const stickX = gp.axes[0] || 0;
  const held = {
    up: btn(PAD_BUTTONS.up) || stickY < -0.6,
    down: btn(PAD_BUTTONS.down) || stickY > 0.6,
    left: btn(PAD_BUTTONS.left) || stickX < -0.6,
    right: btn(PAD_BUTTONS.right) || stickX > 0.6,
    ok: btn(PAD_BUTTONS.ok),
    back: btn(PAD_BUTTONS.back),
  };
  const back = [padPress('up', held.up, now), padPress('left', held.left, now)];
  const fwd = [padPress('down', held.down, now), padPress('right', held.right, now)];
  if (back.includes(true)) padMove(-1);
  if (fwd.includes(true)) padMove(1);
  if (padPress('ok', held.ok, now)) {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.matches('button, a, input, select, summary')) el.click();
    else padMove(0);
  }
  if (padPress('back', held.back, now))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
}

export function bindScreens() {
  mountIcons();
  bindUiSounds(document);
  requestAnimationFrame(padPoll);
  refreshHome();
  recommendCamera();
  applyLangText();
  bindHome(focusMenu);
  $('bPauseRestart').addEventListener('click', () => {
    if (SIM.lesson?.again) {
      APP.startAgain(roundState().at);
      return;
    }
    if (SIM.lesson) {
      APP.startLesson(SIM.lesson.id);
      return;
    }
    keepSeedOnce();
    APP.startDrive(SIM.mode);
  });
  bindStart();
  bindLastStop();
  bindPractice();
  Object.assign(APP, { openStart, openPractice, driveFrom, startWithHints });
  $('bPauseSpot').addEventListener('click', () => {
    const other = otherDrive();
    if (other === 'practice') openPractice();
    else openStart(other);
  });
  $('bStartBack').addEventListener('click', closeSub);
  $('bSpotBack').addEventListener('click', closeSub);
  $('bSettings').addEventListener('click', () => openSub('settings'));
  $('bHelp').addEventListener('click', () => openSub('help'));
  $('bSources').addEventListener('click', () => {
    openSub('help');
    $('helpSources').scrollIntoView();
  });
  $('bPauseSet').addEventListener('click', () => openSub('settings'));
  $('bSetBack').addEventListener('click', closeSub);
  $('bHelpBack').addEventListener('click', closeSub);
  for (const b of $$(':is(#menu, #consent) [data-lang-pick]'))
    b.addEventListener('click', () => setLang(b.dataset.langPick));
  $('bHelpHt').addEventListener('click', () => leaveSubFor(obOpen));
  $('bHomeCam').addEventListener('click', () => obOpen());
  $('bHelpKeys').addEventListener('click', () => {
    $('help').hidden = true;
    openSub('settings');
    pickTab('keys');
    $('tab-keys').focus();
  });
  $('helpJudgeT').innerHTML = bi(JUDGE_TITLE[0], JUDGE_TITLE[1]);
  $('helpJudge').innerHTML = bi(JUDGE_RULE[0], JUDGE_RULE[1]);
  bindFullscreen();
  bindDialogs();
  bindTabs();
  bindKeys();
  bindProgress();
  bindStreetWait();
  bindBoot();
  reloadStaleReturn();
}
