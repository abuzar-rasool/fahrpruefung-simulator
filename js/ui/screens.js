import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { EX, exSummary } from '../sim/examiner.js';
import { busEmit, busOn } from '../core/events.js';
import { isOnboardingDone, loadProgress, recommendNext, saveProgress, skipOnboarding } from '../core/learning.js';
import { bindUiSounds, uiAudioUnlock, uiMusic, uiSfx } from '../audio/uisfx.js';
import { $, $$, $1, bi, isEn, pick } from './dom.js';
import { camNoteRender, fillKeys, renderKeys, saveOpt } from './settings.js';
import { NB, clockText, countText } from './verdict.js';
import { obOpen } from './onboard.js';
import { keepSeedOnce, routeMeta, setTownPickedHook, townRefresh } from './seedui.js';
import { modeOf } from './modes.js';
import { bindFreePicker, closeFreePicker, openFreePicker } from './free-picker.js';
import { APP } from './actions.js';
import { LAYERS, bindDialogs, focusables, openDialog, syncDialogs } from './dialog.js';

const SUBS = ['settings', 'help', 'town', 'freeSpot'];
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
  return $$('#' + id + ' .mList button, #' + id + ' .mSubBtn, #' + id + ' .mLinks button').filter(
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
export function refreshMenu() {
  const prog = loadProgress();
  const onboarded = isOnboardingDone(prog);
  const rec = recommendNext(prog, { hasExamRoute: true });
  const btn = $('bContinue');
  if (btn) {
    btn.dataset.kind = rec.kind;
    btn.dataset.lesson = rec.lessonId || '';
    btn.dataset.mode = rec.kind === 'exam' ? 'exam' : 'free';
  }
  if ($('contT')) $('contT').innerHTML = bi(rec.title[0], rec.title[1]);
  if ($('contS')) $('contS').innerHTML = bi(rec.sub[0], rec.sub[1]);
  if ($('mKicker')) $('mKicker').innerHTML = bi(rec.kicker[0], rec.kicker[1]);
  if ($('bSkipOnboard')) $('bSkipOnboard').hidden = onboarded;
  if ($('mSubRow')) $('mSubRow').hidden = !onboarded;
  const examBtn = $('bExam');
  if (examBtn) {
    examBtn.hidden = rec.kind === 'exam';
    examBtn.innerHTML = bi('Probeprüfung', 'Mock test');
  }
  const pracBtn = $('bPractice');
  if (pracBtn) pracBtn.hidden = rec.kind === 'free';
}

function openSub(id) {
  subFrom = SIM.state === 'pause' ? 'pause' : 'menu';
  subOpener = document.activeElement;
  $('bCal').hidden = subFrom === 'pause';
  uiSfx('whoosh');
  for (const id2 of ['bIntro', 'bHelpKeys', 'bHelpHt']) $(id2).hidden = subFrom === 'pause';
  if (id === 'help') helpPanel('');
  $(id).scrollTop = 0;
  openDialog($(id));
  const list = focusables($(id));
  const first = list.find((el) => el.matches('[aria-selected="true"], [aria-checked="true"]')) || list[0];
  if (first) first.focus({ preventScroll: true });
  $(subFrom).hidden = true;
  busEmit('screenOpened', id);
}
function helpPanel(which) {
  for (const b of $$('#help [data-hpanel]')) b.setAttribute('aria-pressed', String(b.dataset.hpanel === which));
  for (const sec of $$('#help [data-hp]')) sec.hidden = sec.dataset.hp !== which;
  $1('#help .helpPanel').hidden = !which;
}
export function closeSub() {
  if (!subOpen()) return;
  if ($('freeSpot') && !$('freeSpot').hidden) {
    closeFreePicker();
    focusMenu();
    return;
  }
  for (const s of SUBS) $(s).hidden = true;
  $(subFrom === 'pause' && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
  focusMenu();
  if (subOpener instanceof HTMLElement && subOpener.getClientRects().length) subOpener.focus({ preventScroll: true });
}
function leaveSubFor(open) {
  for (const s of SUBS) $(s).hidden = true;
  open();
}

function bindTabs() {
  const tabs = $$('#settings [role="tab"]');
  const pick = (tab) => {
    for (const t of tabs) t.setAttribute('aria-selected', String(t === tab));
    for (const p of $$('#settings .panel')) p.hidden = p.dataset.panel !== tab.dataset.tab;
  };
  for (const t of tabs) t.addEventListener('click', () => pick(t));
  $('settings')
    .querySelector('.tabs')
    .addEventListener('keydown', (ev) => {
      const fwd = ev.key === 'ArrowDown' || ev.key === 'ArrowRight';
      if (!fwd && ev.key !== 'ArrowUp' && ev.key !== 'ArrowLeft') return;
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      const next = tabs[(i + (fwd ? 1 : tabs.length - 1)) % tabs.length];
      pick(next);
      next.focus();
      uiSfx('hover');
    });
}

function bindKeys() {
  window.addEventListener(
    'keydown',
    (ev) => {
      if (SIM.remap || root().classList.contains('booting')) return;
      if (ev.key === 'Escape' && subOpen()) {
        ev.stopPropagation();
        uiSfx('back');
        closeSub();
        return;
      }
      if (!listScreen() || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp')) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      const items = menuItems();
      if (!items.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      const i = items.indexOf(document.activeElement);
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      items[i < 0 ? 0 : (i + step + items.length) % items.length].focus();
    },
    true,
  );
}

export function applyLangText() {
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
export function setLang(v) {
  if (v !== 'de' && v !== 'en') return;
  SIM.opt.lang = v;
  document.body.className = 'lang-' + v;
  root().dataset.lang = v;
  if ($('oLang')) $('oLang').value = v;
  applyLangText();
  saveOpt();
  busEmit('settingChanged', 'lang', v);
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
  let done = false;
  const go = () => {
    if (done || !html.classList.contains('boot-ready')) return;
    done = true;
    uiAudioUnlock();
    boot.classList.add('out');
    html.classList.remove('booting');
    setTimeout(() => {
      boot.hidden = true;
    }, 650);
    uiSfx('reveal');
    const quick = html.classList.contains('boot-quick');
    busEmit('bootDone', { quick, skip: false });
    if (menuOpen() && $('ob').hidden) uiMusic(true);
    focusMenu();
  };
  const ready = () => {
    if (done) return;
    html.classList.add('boot-ready');
    $('bootGo').disabled = false;
    go();
  };
  window.addEventListener('glowlane:ready', ready);
  if (html.dataset.boot === 'ready') ready();
  $('bootGo').addEventListener('click', go);
  boot.addEventListener('pointerdown', (ev) => {
    if (ev.target instanceof Element && ev.target.closest('.seg')) return;
    go();
  });
  window.addEventListener(
    'keydown',
    (ev) => {
      if (done || boot.hidden) return;
      if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape', 'CapsLock'].includes(ev.key)) return;
      const t = ev.target;
      if (t instanceof Element && t.closest('.seg') && (ev.key === 'Enter' || ev.key === ' ')) return;
      ev.preventDefault();
      ev.stopPropagation();
      go();
    },
    true,
  );
  window.addEventListener('glowlane:lang', (ev) => setLang(ev instanceof CustomEvent ? ev.detail : ''));
}

function bindProgress() {
  busOn('driveStart', (mode) => {
    uiMusic(false);
    SIM.opt.lastMode = mode;
    saveOpt();
  });
  busOn('reportViewed', (r) => {
    SIM.opt.lastRun = { mode: r.mode, verdict: r.verdict, at: Date.now() };
    saveOpt();
    uiSfx(r.verdict === 'pass' ? 'pass' : r.verdict === 'fail' ? 'fail' : 'select');
  });
  busOn('menu', () => {
    for (const s of SUBS) $(s).hidden = true;
    refreshMenu();
    townRefresh();
    if (!root().classList.contains('booting') && $('ob').hidden) uiMusic(true);
    requestAnimationFrame(focusMenu);
  });
  busOn('pause', (on) => {
    uiSfx(on ? 'whoosh' : 'back');
    if (on) pauseFill();
    else for (const s of SUBS) $(s).hidden = true;
  });
  busOn('settingChanged', (k) => {
    if (k !== 'lang') return;
    applyLangText();
    townRefresh();
    renderKeys();
    camNoteRender();
  });
  busOn('townChanged', refreshMenu);
  busOn('consentDone', () => {
    refreshMenu();
    requestAnimationFrame(focusMenu);
  });
}

function pauseFaults(practice) {
  const hidden = practice ? SIM.opt.fb === 'off' : !SIM.opt.exFb;
  if (hidden) return ['Fehler zeigen wir am Ende.', 'We show faults at the end.'];
  const s = exSummary();
  if (!s.light && !s.severe && !s.fatal) return ['Bisher keine Fehler', 'No faults so far'];
  return countText(s.severe + s.fatal, s.light);
}

function pauseFill() {
  const practice = SIM.mode === 'train' || SIM.mode === 'free';
  const name = SIM.lesson ? [SIM.lesson.de, SIM.lesson.en] : modeOf(SIM.mode).name;
  const place = routeMeta().place.map(escHtml);
  const time = clockText(EX.t) + NB;
  $('pMode').innerHTML = bi(
    [name[0], time + 'Min', place[0]].join(' · '),
    [name[1], time + 'min', place[1]].join(' · '),
  );
  const faults = pauseFaults(practice);
  $('pFaults').innerHTML = bi(faults[0], faults[1]);
  $('pFaults').hidden = SIM.mode === 'demo';
  $('bPauseRestart').hidden = !practice;
  $('bPauseSpot').hidden = !practice;
  $('bEnd').hidden = SIM.mode === 'demo';
  $('bEndNote').hidden = SIM.mode !== 'exam';
  fillKeys();
  requestAnimationFrame(focusMenu);
}

const PAD_LAYERS = [...LAYERS, 'menu'];
const PAD_BUTTONS = { up: 12, down: 13, left: 14, right: 15, ok: 0, back: 1 };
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
  const next = list[i < 0 ? 0 : (i + step + list.length) % list.length];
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
  if (SIM.state === 'drive' || !navigator.getGamepads) return;
  const gp = [...navigator.getGamepads()].find((g) => g && g.connected && g.mapping === 'standard');
  if (!gp) return;
  const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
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
    if (root().classList.contains('booting') && !$('boot').hidden) $('bootGo').click();
    else if (el instanceof HTMLElement && el.matches('button, a, input, select, summary')) el.click();
    else padMove(0);
  }
  if (padPress('back', held.back, now))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
}

export function bindScreens() {
  bindUiSounds(document);
  requestAnimationFrame(padPoll);
  refreshMenu();
  applyLangText();
  setTownPickedHook(() => {
    if (!$('town').hidden) closeSub();
  });
  if ($('bContinue'))
    $('bContinue').addEventListener('click', () => {
      const btn = $('bContinue');
      if (btn.dataset.mode === 'demo') {
        busEmit('modeSelected', 'demo');
        APP.startDrive('demo');
      } else if (btn.dataset.kind === 'lesson' && btn.dataset.lesson && APP.startLesson) {
        busEmit('modeSelected', 'lesson');
        APP.startLesson(btn.dataset.lesson);
      } else if (btn.dataset.kind === 'free') {
        SIM.freeSpot = null;
        busEmit('modeSelected', 'free');
        APP.startDrive('free');
      } else {
        busEmit('modeSelected', 'exam');
        APP.startDrive('exam');
      }
    });
  if ($('bSkipOnboard'))
    $('bSkipOnboard').addEventListener('click', () => {
      saveProgress(skipOnboarding(loadProgress()));
      refreshMenu();
      focusMenu();
    });
  if ($('bPractice'))
    $('bPractice').addEventListener('click', () => {
      SIM.freeSpot = null;
      busEmit('modeSelected', 'free');
      APP.startDrive('free');
    });
  if ($('bExam'))
    $('bExam').addEventListener('click', () => {
      busEmit('modeSelected', 'exam');
      APP.startDrive('exam');
    });
  $('bPauseRestart').addEventListener('click', () => {
    if (SIM.lesson) {
      APP.startLesson(SIM.lesson.id);
      return;
    }
    keepSeedOnce();
    APP.startDrive(SIM.mode);
  });
  if ($('bLearn')) $('bLearn').addEventListener('click', () => openFreePicker());
  bindFreePicker();
  Object.assign(APP, { openFreePicker });
  $('bSettings').addEventListener('click', () => openSub('settings'));
  $('bHelp').addEventListener('click', () => openSub('help'));
  $('bPauseSet').addEventListener('click', () => openSub('settings'));
  $('bSetBack').addEventListener('click', closeSub);
  $('bHelpBack').addEventListener('click', closeSub);
  $('bTown').addEventListener('click', () => openSub('town'));
  $('bTownBack').addEventListener('click', closeSub);
  for (const b of $$(':is(#menu, #consent) [data-lang-pick]'))
    b.addEventListener('click', () => setLang(b.dataset.langPick));
  $('bIntro').addEventListener('click', () => {
    $('help').hidden = true;
  });
  if ($('bHelpIntroDrive'))
    $('bHelpIntroDrive').addEventListener('click', () =>
      leaveSubFor(() => {
        if (APP.startLesson) APP.startLesson('first-drive');
      }),
    );
  $('bHelpHt').addEventListener('click', () => leaveSubFor(() => obOpen(null, 'cam')));
  $('bHelpKeys').addEventListener('click', () => leaveSubFor(() => obOpen(null, 'keys')));
  for (const b of $$('#help [data-hpanel]'))
    b.addEventListener('click', () => helpPanel(b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.hpanel));
  bindDialogs();
  bindTabs();
  bindKeys();
  bindProgress();
  bindBoot();
}
