import { SIM } from '../core/state.js';
import { busEmit, busOn } from '../core/events.js';
import { loadProgress, recordDrive, saveProgress } from '../core/learning.js';
import { EX } from '../sim/examiner.js';
import { endAccident } from '../sim/accident.js';
import { canKeepDriving } from '../sim/drive.js';
import { RUN } from '../sim/situation-plan.js';
import { INPUT } from '../input/controls.js';
import { obBind } from './onboard.js';
import { speakStop } from '../audio/sound.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, bi } from './dom.js';
import { crashFacts } from './crash-facts.js';
import { camApply, renderKeys, saveOpt } from './settings.js';
import { showReport, showResultAgain } from './report.js';
import { lessonClear } from './lesson-run.js';
import { APP } from './actions.js';
import { keepSeedOnce } from './seedui.js';
import { bindScreens } from './screens.js';

const DRIVEN = ['drive', 'pause', 'accident', 'crash', 'tip', 'look'];

export function bindMenu() {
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
  $('bRecover').onclick = () => (SIM.mode === 'exam' ? APP.driveOn() : APP.recover());
  $('bCrashEnd').onclick = () => showReport({ endedEarly: true });
}
function runNext(act) {
  if (act === 'choose') {
    toMenu();
    APP.openPractice();
    return;
  }
  if (act === 'roam' || (act === 'exam' && SIM.mode !== 'exam')) {
    toMenu();
    APP.openStart(act);
    return;
  }
  if (act === 'hints') {
    APP.startWithHints();
    return;
  }
  if (act === 'driveOn') {
    APP.driveOn();
    return;
  }
  if (act === 'result') {
    showResultAgain();
    return;
  }
  if (act.startsWith('again:')) {
    busEmit('modeSelected', 'again');
    APP.startAgain(Number(act.slice('again:'.length)));
    return;
  }
  if (act.startsWith('topic:')) {
    busEmit('modeSelected', 'topic');
    APP.startTopic(act.slice('topic:'.length));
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
  if (DRIVEN.includes(SIM.state) && SIM.mode !== 'demo') saveProgress(recordDrive(loadProgress(), EX.dist, RUN.done));
  lessonClear();
  endAccident();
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
  const facts = crashFacts(cause.speed);
  $('crashFacts').hidden = !facts;
  $('crashFacts').innerHTML = facts ? bi(facts.de, facts.en) : '';
  $('crashExam').hidden = !exam;
  $('crashPractice').hidden = exam;
  const go = $('bRecover');
  const end = $('bCrashEnd');
  const stay = exam && !canKeepDriving();
  go.hidden = stay;
  $('crashGoOn').hidden = !exam || stay;
  end.innerHTML = exam ? bi('Auswertung ansehen', 'See result') : bi('Beenden und auswerten', 'End and see result');
  end.classList.toggle('go', stay);
  openDialog($('crash'), $('crashT'));
}
export function crashMain() {
  $($('bRecover').hidden ? 'bCrashEnd' : 'bRecover').click();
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
