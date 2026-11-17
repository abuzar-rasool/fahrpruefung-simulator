'use strict';
// Menu, pause and intro screens: switching between the menu and a drive.
// First-run introduction: four short cards on the controls, the looks and how the test works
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
function bindMenu() {
  for (const b of document.querySelectorAll('.mode')) b.onclick = () => startDrive(b.dataset.mode);
  introBind();
  $('bTip').onclick = tipClose; $('bTipOff').onclick = () => { SIM.opt.fb = 'subtle'; $('oFb').value = 'subtle'; saveOpt(); tipClose(); };
  obBind();
  $('bResume').onclick = togglePause; $('bEnd').onclick = showReport; $('bMenu').onclick = toMenu; $('bMenu2').onclick = toMenu;
  $('bAgain').onclick = () => startDrive(SIM.mode); $('bRecover').onclick = recover; $('bCrashEnd').onclick = showReport;
}
function toMenu() { busEmit('menu'); speakStop(); SIM.state = 'menu'; for (const id of ['pause', 'crash', 'report', 'drive', 'tip']) $(id).hidden = true; $('menu').hidden = false; renderKeys(); obMenu(); camApply(); }
function tipClose() { if (SIM.state !== 'tip') return; $('tip').hidden = true; SIM.state = 'drive'; SIM.acc = 0; INPUT.held.clear(); }
function togglePause() {
  if (SIM.state === 'drive') { SIM.state = 'pause'; $('pause').hidden = false; speakStop(); }
  else if (SIM.state === 'pause') { SIM.state = 'drive'; $('pause').hidden = true; SIM.acc = 0; }
}
