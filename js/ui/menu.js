// Menu, pause and intro screens: switching between the menu and a drive.
// First-run introduction: four short cards on the controls, the looks and how the test works
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { INPUT } from '../input/controls.js';
import { obBind, obMenu } from './onboard.js';
import { speakStop } from '../audio/sound.js';
import { $ } from './dom.js';
import { camApply, keyLabel, renderKeys, saveOpt } from './settings.js';
import { showReport } from './report.js';
import { APP } from './actions.js';

function introBind() {
  const pages = document.querySelectorAll('#intro .pg'); let i = 0;
  const kl = (a) => INPUT.map[a].filter((c) => !/^Pad:/.test(c)).map(keyLabel).join(' / ');
  const show = () => { pages.forEach((p, k) => { p.hidden = k !== i; }); $('introN').textContent = (i + 1) + ' / ' + pages.length; $('bIntroPrev').style.visibility = i ? 'visible' : 'hidden'; $('bIntroNext').textContent = i === pages.length - 1 ? 'Los geht’s · Start' : 'Weiter · Next'; for (const el of document.querySelectorAll('#intro [data-key]')) el.textContent = kl(el.dataset.key); };
  const open = () => { i = 0; show(); $('intro').hidden = false; $('menu').hidden = true; }, close = () => { $('intro').hidden = true; $('menu').hidden = false; SIM.opt.introSeen = true; saveOpt(); };
  $('bIntro').onclick = open; $('bIntroPrev').onclick = () => { i = Math.max(0, i - 1); show(); }; $('bIntroNext').onclick = () => { if (i === pages.length - 1) close(); else { i++; show(); } }; $('bIntroSkip').onclick = close;
  // The head-tracking setup comes first on the very first visit (onboard.js); it opens this introduction when it closes
  SIM.introOpen = open;
  if (!SIM.opt.introSeen && SIM.opt.htSetup && !/[?&]nointro/.test(location.search) && !navigator.webdriver) open();
}
// The buttons of the menu, tip, pause, crash and report screens
export function bindMenu() {
  for (const b of document.querySelectorAll('.mode')) b.onclick = () => APP.startDrive(b.dataset.mode);
  introBind();
  $('bTip').onclick = tipClose; $('bTipOff').onclick = () => { SIM.opt.fb = 'subtle'; $('oFb').value = 'subtle'; saveOpt(); tipClose(); };
  obBind();
  $('bResume').onclick = togglePause; $('bEnd').onclick = showReport; $('bMenu').onclick = toMenu; $('bMenu2').onclick = toMenu;
  $('bAgain').onclick = () => APP.startDrive(SIM.mode); $('bRecover').onclick = () => APP.recover(); $('bCrashEnd').onclick = showReport;
}
export function toMenu() { busEmit('menu'); speakStop(); SIM.state = 'menu'; for (const id of ['pause', 'crash', 'report', 'drive', 'tip']) $(id).hidden = true; $('menu').hidden = false; renderKeys(); obMenu(); camApply(); }
export function tipClose() { if (SIM.state !== 'tip') return; $('tip').hidden = true; SIM.state = 'drive'; SIM.acc = 0; INPUT.held.clear(); }
export function togglePause() {
  if (SIM.state === 'drive') { SIM.state = 'pause'; $('pause').hidden = false; speakStop(); }
  else if (SIM.state === 'pause') { SIM.state = 'drive'; $('pause').hidden = true; SIM.acc = 0; }
}
