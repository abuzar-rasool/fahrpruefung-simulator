import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { INPUT } from '../input/controls.js';
import { obBind } from './onboard.js';
import { speakStop } from '../audio/sound.js';
import { $, $$, tx } from './dom.js';
import { camApply, keyLabel, renderKeys, saveOpt } from './settings.js';
import { showReport, reportNextAction } from './report.js';
import { lessonClear } from './lesson-run.js';
import { APP } from './actions.js';
import { bindScreens } from './screens.js';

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
  obBind();
  $('bResume').onclick = togglePause;
  $('bEnd').onclick = () => showReport({ endedEarly: true });
  $('bMenu').onclick = toMenu;
  $('bMenu2').onclick = toMenu;
  $('bAgain').onclick = () => {
    const act = reportNextAction();
    if (act && act.kind === 'town') {
      toMenu();
      if ($('bTown')) $('bTown').click();
      return;
    }
    if (act && act.kind === 'lesson' && act.lessonId && APP.startLesson) APP.startLesson(act.lessonId);
    else APP.startDrive(act && act.mode ? act.mode : SIM.mode);
  };
  $('bRecover').onclick = () => APP.recover();
  $('bCrashEnd').onclick = () => showReport({ endedEarly: true });
}
export function toMenu() {
  lessonClear();
  speakStop();
  SIM.state = 'menu';
  for (const id of ['pause', 'crash', 'report', 'drive', 'tip', 'faceWait']) $(id).hidden = true;
  $('menu').hidden = false;
  busEmit('menu');
  renderKeys();
  camApply();
}
export function tipClose() {
  if (SIM.state !== 'tip') return;
  $('tip').hidden = true;
  SIM.state = 'drive';
  SIM.acc = 0;
  INPUT.held.clear();
}
export function togglePause() {
  if (SIM.state === 'drive') {
    SIM.state = 'pause';
    $('pause').hidden = false;
    speakStop();
    busEmit('pause', true);
  } else if (SIM.state === 'pause') {
    SIM.state = 'drive';
    $('pause').hidden = true;
    SIM.acc = 0;
    busEmit('pause', false);
  }
}
