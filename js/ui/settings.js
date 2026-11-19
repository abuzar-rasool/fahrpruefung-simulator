import { SIM } from '../core/state.js';
import { ACTIONS, INPUT, inputLoadMap } from '../input/controls.js';
import { HT, htStart, htStop } from '../input/headtrack.js';
import { audio, speakStop } from '../audio/sound.js';
import { $ } from './dom.js';
import { camViewShow } from './camview.js';
import { busEmit } from '../core/events.js';
import { conditionsDefaultOnce } from '../core/conditions.js';

let keyLayout = null;
export function loadKeyLayout() {
  if (navigator.keyboard && navigator.keyboard.getLayoutMap)
    navigator.keyboard
      .getLayoutMap()
      .then((m) => {
        keyLayout = m;
        renderKeys();
      })
      .catch(() => {});
}
export function loadOpt() {
  let saved = {};
  try {
    const v = JSON.parse(localStorage.getItem('fahrsim') || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) saved = v;
  } catch (e) {}
  for (const k of Object.keys(saved))
    if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') SIM.opt[k] = saved[k];
  conditionsDefaultOnce(saved);
  SIM.opt.trans = SIM.opt.trans || 'auto';
  inputLoadMap(SIM.opt.keys);
  if (SIM.opt.fovUser == null) SIM.opt.fovUser = SIM.opt.fov !== 62;
  if (!SIM.opt.fovUser) SIM.opt.fov = window.innerWidth / Math.max(1, window.innerHeight) >= 1.77 ? 70 : 62;
}
export function saveOpt() {
  SIM.opt.keys = {};
  for (const k in INPUT.map) SIM.opt.keys[k] = INPUT.map[k].filter((c) => !/^(Pad|Touch):/.test(c));
  try {
    localStorage.setItem('fahrsim', JSON.stringify(SIM.opt));
  } catch (e) {}
}
export function keyLabel(code) {
  const fixed = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Space: 'Leertaste',
    ShiftLeft: 'Shift',
    Enter: 'Enter',
  };
  if (fixed[code]) return fixed[code];
  if (keyLayout && keyLayout.get(code)) return keyLayout.get(code).toUpperCase();
  return code.replace(/^Key|^Digit/, '');
}
export function renderKeys() {
  const box = $('keys');
  box.innerHTML = '';
  for (const a of ACTIONS) {
    const row = document.createElement('div');
    const b = document.createElement('button');
    row.innerHTML = '<span>' + a.de + ' <span style="color:var(--dim)">· ' + a.en + '</span></span>';
    b.textContent = INPUT.map[a.id]
      .filter((c) => !/^(Pad|Touch):/.test(c))
      .map(keyLabel)
      .join(' / ');
    b.title = 'Neue Taste drücken';
    b.onclick = () => {
      SIM.remap = a.id;
      renderKeys();
    };
    if (SIM.remap === a.id) {
      b.textContent = 'Taste drücken …';
      b.className = 'wait';
    }
    row.appendChild(b);
    box.appendChild(row);
  }
}
export function bindOptions() {
  const o = SIM.opt;
  const sel = [
    ['oFb', 'fb'],
    ['oLang', 'lang'],
    ['oSteer', 'steer'],
    ['oDens', 'dens'],
    ['oTrans', 'trans'],
    ['oHtMode', 'htMode'],
  ];
  const chk = [
    ['oExFb', 'exFb'],
    ['oIsa', 'isa'],
    ['oVoice', 'voice'],
    ['oHint', 'hint'],
    ['oSound', 'sound'],
    ['oCam', 'cam'],
    ['oCamView', 'selfView'],
  ];
  const langCls = () => {
    document.body.className = 'lang-' + o.lang;
  };
  langCls();
  for (const [id, k] of sel) {
    $(id).value = o[k];
    $(id).onchange = () => {
      o[k] = $(id).value;
      saveOpt();
      langCls();
      busEmit('settingChanged', k, o[k]);
    };
  }
  for (const [id, k] of [
    ['oSeatH', 'seatH'],
    ['oSeatX', 'seatX'],
    ['oFov', 'fov'],
    ['oGain', 'htGain'],
    ['oSens', 'steerSens'],
  ]) {
    $(id).value = o[k];
    $(id).oninput = () => {
      o[k] = +$(id).value;
      if (k === 'fov') o.fovUser = true;
      SIM.aim = true;
      saveOpt();
    };
  }
  for (const [id, k] of chk) {
    $(id).checked = !!o[k];
    $(id).onchange = () => {
      o[k] = $(id).checked;
      saveOpt();
      busEmit('settingChanged', k, o[k]);
      if (k === 'cam' || k === 'selfView') camApply();
      if (k === 'sound' && audio) audio.master.gain.value = o.sound ? 1 : 0;
      if ((k === 'sound' || k === 'voice') && !o[k]) speakStop();
    };
  }
}
export function camApply() {
  const o = SIM.opt;
  const st = (s) => {
    $('camNote').textContent =
      'Kopf-Tracking: ' +
      s +
      (s === 'aktiv'
        ? '. Schau geradeaus und drück die Zentrieren-Taste (' +
          INPUT.map.recenter
            .filter((c) => !/^(Pad|Touch):/.test(c))
            .map(keyLabel)
            .join('/') +
          '), um die Mitte festzulegen.'
        : '');
  };
  if (o.cam && !HT.on && HT.status === 'off') htStart($('cam'), st);
  else if (!o.cam && (HT.on || HT.stream)) {
    htStop();
    st('aus');
  }
  camViewShow(!!(o.cam && o.selfView && SIM.state === 'drive'));
  $('camstat').hidden = !o.cam;
}
