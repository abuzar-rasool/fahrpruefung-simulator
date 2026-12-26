import { clamp } from '../core/util.js';
import { busEmit } from '../core/events.js';
import { SIM } from '../core/state.js';
import { AP } from '../sim/autopilot.js';
import { INPUT, keyUnused, layoutOf } from '../input/controls.js';
import { P, playerAction } from '../sim/player.js';
import { htCalibrate } from '../input/headtrack.js';
import { actionSound, sfx } from '../audio/sound.js';
import { chooseLayout, remapKey } from '../ui/settings.js';
import { repeatInstruction, tipOpen } from '../ui/hud.js';
import { bindMenu, crashMain, tipClose, togglePause } from '../ui/menu.js';
import { testFromHere } from '../ui/test-here.js';
import { driveCovered } from './interrupts.js';
import { bindTouch } from './touch.js';

export function bindInput() {
  const setting = document.querySelector('input#oLaneGuide');
  const examSetting = document.querySelector('input#oExamTyrePaths');
  if (!(setting instanceof HTMLInputElement && examSetting instanceof HTMLInputElement))
    throw new Error('Missing lane guide setting');
  const togglePaths = () => {
    if (SIM.state !== 'drive') return;
    const option = SIM.mode === 'exam' ? examSetting : setting;
    option.checked = !option.checked;
    option.dispatchEvent(new Event('change'));
  };
  document.getElementById('instr').addEventListener('click', (ev) => {
    if (ev.currentTarget instanceof HTMLElement) ev.currentTarget.blur();
    repeatInstruction();
  });
  window.addEventListener('keydown', (ev) => {
    const c = ev.code;
    if (SIM.remap) {
      ev.preventDefault();
      remapKey(c);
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
    if (SIM.state === 'drive' && driveCovered()) return;
    if (c === 'Escape' || (c === 'KeyP' && keyUnused(c) && SIM.state !== 'menu')) {
      const subOpen = ['settings', 'help', 'start', 'freeSpot'].some((id) => {
        const el = document.getElementById(id);
        return el && !el.hidden;
      });
      if (!ev.repeat && !subOpen && (SIM.state === 'drive' || SIM.state === 'pause')) togglePause();
      return;
    }
    const look = ['mirror', 'shL', 'shR'].find((a) => INPUT.map[a].includes(c));
    if (look && INPUT.lookKeys && (SIM.state === 'drive' || SIM.state === 'onboard') && !ev.repeat) INPUT.tap = look;
    if (SIM.state === 'onboard' && look) {
      INPUT.held.add(c);
      return;
    }
    if (SIM.state !== 'drive') return;
    if (!INPUT.layout && !AP.on && layoutOf(c)) {
      chooseLayout(layoutOf(c));
      busEmit('layoutFound');
    }
    if (c === 'KeyG' && (SIM.help || SIM.mode === 'exam') && !ev.altKey && !ev.metaKey && !ev.ctrlKey && keyUnused(c)) {
      if (!ev.repeat) togglePaths();
      return;
    }
    if (c === 'KeyC' && keyUnused(c) && !P.manual && !AP.on && !ev.repeat && !ev.altKey && !ev.metaKey && !ev.ctrlKey) {
      playerAction('cruise');
      sfx('click');
      return;
    }
    if (INPUT.map.repeat && INPUT.map.repeat.includes(c)) {
      repeatInstruction();
      return;
    }
    if (c === 'KeyT' && keyUnused(c) && SIM.lastFault && !AP.on && (SIM.help || SIM.opt.exFb)) {
      tipOpen(SIM.lastFault);
      return;
    }
    if (INPUT.map.test.includes(c) && !ev.repeat && !AP.on && testFromHere()) {
      ev.preventDefault();
      return;
    }
    if (/^Arrow|^Space$/.test(c)) ev.preventDefault();
    if (INPUT.held.has(c)) return;
    INPUT.held.add(c);
    if (AP.on) return;
    for (const a of ['indL', 'indR', 'hand', 'gear', 'gearUp', 'gearDn', 'lights', 'wiper', 'hazard'])
      if (INPUT.map[a].includes(c)) {
        playerAction(a);
        actionSound(a);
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
