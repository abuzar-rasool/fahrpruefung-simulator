// Keyboard and mouse events: held keys for the car, single presses for car actions, menus and the pause screen.
// App glue: it connects the input devices to the simulation and the screens.
import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { AP } from '../sim/autopilot.js';
import { INPUT } from '../input/controls.js';
import { P, playerAction } from '../sim/player.js';
import { htCalibrate } from '../input/headtrack.js';
import { sfx } from '../audio/sound.js';
import { renderKeys, saveOpt } from '../ui/settings.js';
import { tipOpen } from '../ui/hud.js';
import { bindMenu, tipClose, togglePause } from '../ui/menu.js';
import { recover } from './main.js';

export function bindInput() {
  window.addEventListener('keydown', (ev) => {
    const c = ev.code;
    if (SIM.remap) {
      ev.preventDefault();
      if (c !== 'Escape') {
        // a key belongs to one action only: an action that had it gets this action's old key instead (a swap)
        const a = SIM.remap, old = INPUT.map[a].filter((k) => !/^Pad:/.test(k));
        for (const o in INPUT.map) if (o !== a && INPUT.map[o].includes(c)) INPUT.map[o] = INPUT.map[o].filter((k) => k !== c).concat(old.length ? [old[0]] : []);
        INPUT.map[a] = [c, 'Pad:' + a];
      }
      SIM.remap = null; saveOpt(); renderKeys(); return;
    }
    if (c === 'Escape' || (c === 'KeyP' && SIM.state !== 'menu')) { if (SIM.state === 'drive' || SIM.state === 'pause') togglePause(); return; }
    if (SIM.state === 'crash' && (c === 'Enter' || c === 'Space')) { ev.preventDefault(); recover(); return; }
    if (SIM.state === 'tip' && (c === 'Enter' || c === 'Space')) { ev.preventDefault(); tipClose(); return; }
    // look keys also work in the head-tracking practice; a tap shorter than one frame still counts (INPUT.tap)
    const look = ['mirror', 'shL', 'shR'].find((a) => INPUT.map[a].includes(c));
    if (look && (SIM.state === 'drive' || SIM.state === 'onboard') && !ev.repeat) INPUT.tap = look;
    if (SIM.state === 'onboard' && look) { INPUT.held.add(c); return; }
    if (SIM.state !== 'drive') return;
    if (c === 'KeyT' && SIM.lastFault && !AP.on && SIM.help) { tipOpen(SIM.lastFault); return; }
    if (/^Arrow|^Space$/.test(c)) ev.preventDefault();
    if (INPUT.held.has(c)) return; INPUT.held.add(c);
    if (AP.on) return;
    if (/^Digit[1-5]$/.test(c)) { const v = [30, 50, 70, 100, 130][+c.slice(5) - 1]; P.limiter = P.limiter === v ? 0 : v; sfx('click'); return; }
    for (const a of ['indL', 'indR', 'hand', 'gear', 'lim', 'gearUp', 'gearDn', 'lights', 'wiper']) if (INPUT.map[a].includes(c)) { playerAction(a); sfx(a === 'hand' ? 'hand' : 'click'); }
    if (INPUT.map.recenter.includes(c)) htCalibrate();
  });
  window.addEventListener('keyup', (ev) => INPUT.held.delete(ev.code));
  window.addEventListener('blur', () => INPUT.held.clear());
  window.addEventListener('mousemove', (ev) => { INPUT.mouseX = clamp((ev.clientX / window.innerWidth - 0.5) * 2 / 0.7, -1, 1); });
  bindMenu();
}
