import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { INPUT } from '../input/controls.js';
import { obBind, obMenu } from './onboard.js';
import { speakStop } from '../audio/sound.js';
import { $, $$ } from './dom.js';
import { camApply, keyLabel, renderKeys, saveOpt } from './settings.js';
import { showReport } from './report.js';
import { APP } from './actions.js';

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
    $('bIntroNext').textContent = i === pages.length - 1 ? 'Los geht’s · Start' : 'Weiter · Next';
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
  if (!SIM.opt.introSeen && SIM.opt.htSetup && !/[?&]nointro/.test(location.search) && !navigator.webdriver) open();
}
export function bindMenu() {
  for (const b of $$('.mode'))
    b.onclick = () => {
      busEmit('modeSelected', b.dataset.mode);
      APP.startDrive(b.dataset.mode);
    };
  introBind();
  $('bTip').onclick = tipClose;
  $('bTipOff').onclick = () => {
    SIM.opt.fb = 'subtle';
    $('oFb').value = 'subtle';
    saveOpt();
    tipClose();
  };
  obBind();
  $('bResume').onclick = togglePause;
  $('bEnd').onclick = showReport;
  $('bMenu').onclick = toMenu;
  $('bMenu2').onclick = toMenu;
  $('bAgain').onclick = () => APP.startDrive(SIM.mode);
  $('bRecover').onclick = () => APP.recover();
  $('bCrashEnd').onclick = showReport;
}
export function toMenu() {
  busEmit('menu');
  speakStop();
  SIM.state = 'menu';
  for (const id of ['pause', 'crash', 'report', 'drive', 'tip']) $(id).hidden = true;
  $('menu').hidden = false;
  renderKeys();
  obMenu();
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
