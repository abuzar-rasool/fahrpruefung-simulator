import { SIM } from '../core/state.js';
import { busEmit, busOn } from '../core/events.js';
import { loadProgress, recordDistance, saveProgress } from '../core/learning.js';
import { EX } from '../sim/examiner.js';
import { INPUT } from '../input/controls.js';
import { obBind } from './onboard.js';
import { speakStop } from '../audio/sound.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, $$, bi, tx } from './dom.js';
import { camApply, keyLabel, renderKeys, saveOpt } from './settings.js';
import { showReport } from './report.js';
import { lessonClear } from './lesson-run.js';
import { APP } from './actions.js';
import { keepSeedOnce } from './seedui.js';
import { bindScreens } from './screens.js';

const DRIVEN = ['drive', 'pause', 'crash', 'tip', 'look'];

function introBind() {
  const pages = $$('#intro .pg');
  let i = 0;
  const kl = (a) =>
    INPUT.map[a]
      .filter((c) => !/^(Pad|Touch):/.test(c))
      .map(keyLabel)
      .join(' / ');
  const show = () => {
    pages.forEach((p, k) => {
      p.hidden = k !== i;
    });
    $('introN').textContent = i + 1 + ' / ' + pages.length;
    $('bIntroPrev').style.visibility = i ? 'visible' : 'hidden';
    $('bIntroNext').textContent = i === pages.length - 1 ? tx('Los geht’s', 'Start') : tx('Weiter', 'Next');
    for (const el of $$('#intro [data-key]')) el.textContent = kl(el.dataset.key);
  };
  const open = () => {
    i = 0;
    show();
    $('intro').hidden = false;
    $('menu').hidden = true;
  };
  const close = (skipped) => {
    busEmit('introClosed', { page: i + 1, pages: pages.length, skipped });
    $('intro').hidden = true;
    $('menu').hidden = false;
    SIM.opt.introSeen = true;
    saveOpt();
  };
  $('bIntro').onclick = open;
  $('bIntroPrev').onclick = () => {
    i = Math.max(0, i - 1);
    show();
  };
  $('bIntroNext').onclick = () => {
    if (i === pages.length - 1) close(false);
    else {
      i++;
      show();
    }
  };
  $('bIntroSkip').onclick = () => close(true);
  SIM.introOpen = open;
}
export function bindMenu() {
  for (const b of $$('.mode[data-mode]'))
    b.onclick = () => {
      busEmit('modeSelected', b.dataset.mode);
      APP.startDrive(b.dataset.mode);
    };
  introBind();
  bindScreens();
  $('bTip').onclick = tipClose;
  $('bTipOff').onclick = () => {
    SIM.opt.fb = 'subtle';
    if ($('oFb')) $('oFb').value = 'subtle';
    saveOpt();
    busEmit('settingChanged', 'fb', 'subtle');
    tipClose();
  };
  busOn('tipOpened', () => queueMicrotask(keepParagraphSigns));
  obBind();
  $('bResume').onclick = togglePause;
  $('bEnd').onclick = () => showReport({ endedEarly: true });
  $('bMenu').onclick = toMenu;
  $('bMenu2').onclick = toMenu;
  for (const id of ['bAgain', 'bRepAlt']) $(id).onclick = () => runNext($(id).dataset.act);
  $('bRecover').onclick = () => APP.recover();
  $('bCrashEnd').onclick = () => showReport({ endedEarly: true });
}
function runNext(act) {
  if (act === 'choose') {
    $('report').hidden = true;
    APP.openFreePicker();
    return;
  }
  if (act.startsWith('lesson:')) {
    busEmit('modeSelected', 'lesson');
    APP.startLesson(act.slice('lesson:'.length));
    return;
  }
  const mode = act === 'continue' ? SIM.mode : 'exam';
  if (act === 'same' || mode === 'free') keepSeedOnce();
  busEmit('modeSelected', mode);
  APP.startDrive(mode);
}
export function toMenu() {
  if (DRIVEN.includes(SIM.state) && SIM.mode !== 'demo') saveProgress(recordDistance(loadProgress(), EX.dist));
  lessonClear();
  speakStop();
  SIM.state = 'menu';
  for (const id of ['pause', 'crash', 'report', 'drive', 'tip', 'faceWait']) $(id).hidden = true;
  $('menu').hidden = false;
  busEmit('menu');
  renderKeys();
  camApply();
}
export function crashOpen(cause) {
  const exam = SIM.mode === 'exam';
  SIM.state = 'crash';
  INPUT.held.clear();
  $('crashDe').textContent = cause.de;
  $('crashEn').textContent = cause.en;
  $('crashExam').hidden = !exam;
  $('crashPractice').hidden = exam;
  const go = $('bRecover');
  const end = $('bCrashEnd');
  go.innerHTML = exam ? bi('Zum Üben weiterfahren', 'Continue for practice') : bi('Weiterfahren', 'Continue');
  end.innerHTML = exam ? bi('Auswertung ansehen', 'See result') : bi('Beenden und auswerten', 'End and see result');
  go.classList.toggle('go', !exam);
  end.classList.toggle('go', exam);
  go.parentElement.prepend(exam ? end : go);
  openDialog($('crash'), $('crashT'));
}
export function crashMain() {
  $(SIM.mode === 'exam' ? 'bCrashEnd' : 'bRecover').click();
}
function keepParagraphSigns() {
  for (const id of ['tipDe', 'tipHowDe']) $(id).textContent = $(id).textContent.replace(/§ (?=\d)/g, '§\u00a0');
}
export function tipClose() {
  if (SIM.state !== 'tip') return;
  SIM.state = 'drive';
  SIM.acc = 0;
  INPUT.held.clear();
  closeDialog($('tip'));
}
export function togglePause() {
  if (SIM.state === 'drive') {
    SIM.state = 'pause';
    openDialog($('pause'), $('bResume'));
    speakStop();
    busEmit('pause', true);
  } else if (SIM.state === 'pause') {
    SIM.state = 'drive';
    SIM.acc = 0;
    closeDialog($('pause'));
    busEmit('pause', false);
  }
}
