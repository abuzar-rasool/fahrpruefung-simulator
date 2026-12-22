import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { AP } from '../sim/autopilot.js';
import { INPUT } from '../input/controls.js';
import { P, playerAction } from '../sim/player.js';
import { htCalibrate } from '../input/headtrack.js';
import { sfx } from '../audio/sound.js';
import { renderKeys, saveOpt } from '../ui/settings.js';
import { repeatInstruction, tipOpen } from '../ui/hud.js';
import { bindMenu, crashMain, tipClose, togglePause } from '../ui/menu.js';
import { bindTouch } from './touch.js';

export function bindInput() {
  const guide = document.getElementById('guideToggle');
  const setting = document.querySelector('input#oLaneGuide');
  const examSetting = document.querySelector('input#oExamTyrePaths');
  if (!(setting instanceof HTMLInputElement && examSetting instanceof HTMLInputElement))
    throw new Error('Missing lane guide setting');
  const syncGuide = () => guide.setAttribute('aria-pressed', String(SIM.opt.laneGuide));
  syncGuide();
  setting.addEventListener('change', syncGuide);
  const togglePaths = () => {
    if (SIM.state !== 'drive') return;
    const option = SIM.mode === 'exam' ? examSetting : setting;
    option.checked = !option.checked;
    option.dispatchEvent(new Event('change'));
    guide.blur();
  };
  guide.onclick = togglePaths;
  document.getElementById('instr').addEventListener('click', repeatInstruction);
  window.addEventListener('keydown', (ev) => {
    const c = ev.code;
    if (SIM.remap) {
      ev.preventDefault();
      if (c !== 'Escape') {
        const a = SIM.remap;
        const old = INPUT.map[a].filter((k) => !/^(Pad|Touch):/.test(k));
        for (const o in INPUT.map)
          if (o !== a && INPUT.map[o].includes(c))
            INPUT.map[o] = INPUT.map[o].filter((k) => k !== c).concat(old.length ? [old[0]] : []);
        INPUT.map[a] = [c, 'Pad:' + a, 'Touch:' + a];
      }
      SIM.remap = null;
      saveOpt();
      renderKeys();
      return;
    }
    const onButton = ev.target instanceof HTMLElement && !!ev.target.closest('button, a');
    if (SIM.state === 'tip') {
      if (c !== 'Escape' && (onButton || (c !== 'Enter' && c !== 'Space'))) return;
      ev.preventDefault();
      if (!ev.repeat) tipClose();
      return;
    }
    if (SIM.state === 'crash') {
      if (c !== 'Enter' || onButton || ev.repeat) return;
      ev.preventDefault();
      crashMain();
      return;
    }
    if (c === 'Escape' || (c === 'KeyP' && SIM.state !== 'menu')) {
      const subOpen = ['settings', 'help', 'town', 'freeSpot'].some((id) => {
        const el = document.getElementById(id);
        return el && !el.hidden;
      });
      if (!subOpen && (SIM.state === 'drive' || SIM.state === 'pause')) togglePause();
      return;
    }
    const look = ['mirror', 'shL', 'shR'].find((a) => INPUT.map[a].includes(c));
    if (look && INPUT.lookKeys && (SIM.state === 'drive' || SIM.state === 'onboard') && !ev.repeat) INPUT.tap = look;
    if (SIM.state === 'onboard' && look) {
      INPUT.held.add(c);
      return;
    }
    if (SIM.state !== 'drive') return;
    if (
      c === 'KeyG' &&
      (SIM.help || SIM.mode === 'exam') &&
      !ev.altKey &&
      !ev.metaKey &&
      !ev.ctrlKey &&
      !Object.values(INPUT.map).some((keys) => keys.includes(c))
    ) {
      if (!ev.repeat) togglePaths();
      return;
    }
    if (c === 'KeyC' && !P.manual && !AP.on && !ev.repeat && !ev.altKey && !ev.metaKey && !ev.ctrlKey) {
      playerAction('cruise');
      sfx('click');
      return;
    }
    if (INPUT.map.repeat && INPUT.map.repeat.includes(c)) {
      repeatInstruction();
      return;
    }
    if (c === 'KeyT' && SIM.lastFault && !AP.on && (SIM.help || SIM.opt.exFb)) {
      tipOpen(SIM.lastFault);
      return;
    }
    if (/^Arrow|^Space$/.test(c)) ev.preventDefault();
    if (INPUT.held.has(c)) return;
    INPUT.held.add(c);
    if (AP.on) return;
    for (const a of ['indL', 'indR', 'hand', 'gear', 'gearUp', 'gearDn', 'lights', 'wiper'])
      if (INPUT.map[a].includes(c)) {
        playerAction(a);
        sfx(a === 'hand' ? 'hand' : 'click');
      }
    if (INPUT.map.recenter.includes(c)) htCalibrate();
  });
  window.addEventListener('keyup', (ev) => INPUT.held.delete(ev.code));
  window.addEventListener('blur', () => INPUT.held.clear());
  window.addEventListener('mousemove', (ev) => {
    INPUT.mouseX = clamp(((ev.clientX / window.innerWidth - 0.5) * 2) / 0.7, -1, 1);
  });
  bindMenu();
  bindTouch();
}
