// Settings: stored options (localStorage), the key-binding table and the camera preview switch.
import { SIM } from '../core/state.js';
import { ACTIONS, INPUT, inputLoadMap } from '../input/controls.js';
import { HT, htStart, htStop } from '../input/headtrack.js';
import { audio } from '../audio/sound.js';
import { $ } from './dom.js';

// Stored settings are data from the browser's storage: only a plain object is taken, and never keys that would
// change object prototypes (a crafted '__proto__' entry would otherwise reach Object.prototype through the setter).
// The keyboard layout (for key labels like Z/Y on a German keyboard); null until the browser reports it
let keyLayout = null;
export function loadKeyLayout() {
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then((m) => { keyLayout = m; renderKeys(); }).catch(() => {});
}
export function loadOpt() {
  let saved = {}; try { const v = JSON.parse(localStorage.getItem('fahrsim') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) saved = v; } catch (e) { /* storage unavailable or broken: defaults */ }
  for (const k of Object.keys(saved)) if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') SIM.opt[k] = saved[k]; SIM.opt.trans = SIM.opt.trans || 'auto'; inputLoadMap(SIM.opt.keys);
  // Field of view: 70 on wide screens (16:9 and wider), 62 otherwise, until the user moves the slider
  if (SIM.opt.fovUser == null) SIM.opt.fovUser = SIM.opt.fov !== 62; if (!SIM.opt.fovUser) SIM.opt.fov = window.innerWidth / Math.max(1, window.innerHeight) >= 1.77 ? 70 : 62; }
export function saveOpt() { SIM.opt.keys = {}; for (const k in INPUT.map) SIM.opt.keys[k] = INPUT.map[k].filter((c) => !/^Pad:/.test(c)); try { localStorage.setItem('fahrsim', JSON.stringify(SIM.opt)); } catch (e) { /* ignore */ } }
export function keyLabel(code) {
  const fixed = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Leertaste', ShiftLeft: 'Shift', Enter: 'Enter' };
  if (fixed[code]) return fixed[code];
  if (keyLayout && keyLayout.get(code)) return keyLayout.get(code).toUpperCase();
  return code.replace(/^Key|^Digit/, '');
}
export function renderKeys() {
  const box = $('keys'); box.innerHTML = '';
  for (const a of ACTIONS) {
    const row = document.createElement('div'), b = document.createElement('button');
    row.innerHTML = '<span>' + a[1] + ' <span style="color:var(--dim)">· ' + a[2] + '</span></span>';
    b.textContent = INPUT.map[a[0]].filter((c) => !/^Pad:/.test(c)).map(keyLabel).join(' / '); b.title = 'Neue Taste drücken';
    b.onclick = () => { SIM.remap = a[0]; renderKeys(); };
    if (SIM.remap === a[0]) { b.textContent = 'Taste drücken …'; b.className = 'wait'; }
    row.appendChild(b); box.appendChild(row);
  }
}
export function bindOptions() {
  const o = SIM.opt, sel = [['oFb', 'fb'], ['oLang', 'lang'], ['oSteer', 'steer'], ['oDens', 'dens'], ['oTrans', 'trans'], ['oHtMode', 'htMode']], chk = [['oExFb', 'exFb'], ['oIsa', 'isa'], ['oVoice', 'voice'], ['oHint', 'hint'], ['oSound', 'sound'], ['oCam', 'cam'], ['oCamView', 'selfView']];
  const langCls = () => { document.body.className = 'lang-' + o.lang; }; langCls();
  for (const [id, k] of sel) { $(id).value = o[k]; $(id).onchange = () => { o[k] = $(id).value; saveOpt(); langCls(); }; }
  for (const [id, k] of [['oSeatH', 'seatH'], ['oSeatX', 'seatX'], ['oFov', 'fov'], ['oGain', 'htGain'], ['oSens', 'steerSens']]) { $(id).value = o[k]; $(id).oninput = () => { o[k] = +$(id).value; if (k === 'fov') o.fovUser = true; SIM.aim = true; saveOpt(); }; }
  for (const [id, k] of chk) { $(id).checked = !!o[k]; $(id).onchange = () => { o[k] = $(id).checked; saveOpt(); if (k === 'cam' || k === 'selfView') camApply(); if (k === 'sound' && audio) audio.master.gain.value = o.sound ? 1 : 0; }; }
}
export function camApply() {
  const o = SIM.opt, st = (s) => { $('camNote').textContent = 'Kopf-Tracking: ' + s + (s === 'aktiv' ? '. Schau geradeaus und drück die Zentrieren-Taste (' + INPUT.map.recenter.filter((c) => !/^Pad:/.test(c)).map(keyLabel).join('/') + '), um die Mitte festzulegen.' : ''); };
  if (o.cam && !HT.on && HT.status === 'off') htStart($('cam'), st);
  else if (!o.cam && (HT.on || HT.stream)) { htStop(); st('aus'); }
  $('cam').hidden = !(o.cam && o.selfView && SIM.state === 'drive'); $('camstat').hidden = !o.cam;
}
