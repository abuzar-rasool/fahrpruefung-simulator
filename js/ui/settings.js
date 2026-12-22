import { HELP_LEVELS, SIM } from '../core/state.js';
import { ACTIONS, INPUT, inputLoadMap } from '../input/controls.js';
import { HT, htStart, htStop } from '../input/headtrack.js';
import { audio, speakStop } from '../audio/sound.js';
import { $, $$, bi, langFromBrowser, tx } from './dom.js';
import { escHtml } from '../core/util.js';
import { camViewShow } from './camview.js';
import { busEmit } from '../core/events.js';
import { conditionsDefaultOnce } from '../core/conditions.js';

const LOOK_ACTIONS = ['shL', 'shR', 'mirror'];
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
  if (SIM.opt.lang !== 'de' && SIM.opt.lang !== 'en') SIM.opt.lang = langFromBrowser();
  if (saved.hands == null) SIM.opt.hands = false;
  SIM.opt.trans = SIM.opt.trans || 'auto';
  if (saved.assistV !== 2) {
    SIM.opt.keyAssist = 'off';
    SIM.opt.assistV = 2;
  } else if (!HELP_LEVELS.includes(SIM.opt.keyAssist)) {
    SIM.opt.keyAssist = 'off';
  }
  if (saved.exFbV !== 2) {
    SIM.opt.exFb = true;
    SIM.opt.exFbV = 2;
  }
  if (!['auto', 'high', 'low'].includes(SIM.opt.gfx)) SIM.opt.gfx = 'auto';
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
    Space: tx('Leertaste', 'Space'),
    ShiftLeft: 'Shift',
    Enter: 'Enter',
  };
  if (fixed[code]) return fixed[code];
  if (keyLayout && keyLayout.get(code)) return keyLayout.get(code).toUpperCase();
  return code.replace(/^Key|^Digit/, '');
}
const ownKeys = (id) => INPUT.map[id].filter((c) => !/^(Pad|Touch):/.test(c));
const keyFree = (code) => !Object.values(INPUT.map).some((codes) => codes.includes(code));
export const actionKeys = (id) => [...new Set((INPUT.map[id] ? ownKeys(id) : []).map(keyLabel))];

const kbd = (label) => '<kbd>' + escHtml(label) + '</kbd>';
const firstKeys = (ids) => ids.map((id) => actionKeys(id)[0]).filter(Boolean);
export function keyLegendHtml() {
  const manual = SIM.opt.trans === 'manual';
  const rows = [
    [firstKeys(['gas', 'left', 'brake', 'right']), 'Fahren und lenken', 'Drive and steer'],
    [firstKeys(['indL', 'indR']), 'Blinker', 'Signals'],
  ];
  if (INPUT.lookKeys)
    rows.push(
      [firstKeys(['mirror']), 'Spiegel', 'Mirror'],
      [firstKeys(['shL', 'shR']), 'Schulterblick', 'Shoulder check'],
    );
  rows.push([firstKeys(['repeat']), 'Ansage wiederholen', 'Repeat instruction']);
  if (!manual) rows.push([firstKeys(['gear']), 'Rückwärtsgang', 'Reverse']);
  if (!manual) rows.push([[keyLabel('KeyC')], 'Tempo halten', 'Hold speed']);
  return rows
    .filter(([keys]) => keys.length)
    .map(([keys, de, en]) => '<li><span class="legKeys">' + keys.map(kbd).join('') + '</span>' + bi(de, en) + '</li>')
    .join('');
}

const usedActions = () => ACTIONS.filter((a) => INPUT.lookKeys || !LOOK_ACTIONS.includes(a.id));
const keyTableHtml = () =>
  usedActions()
    .map(
      (a) =>
        '<li><span>' +
        bi(a.de, a.en) +
        '</span><span class="legKeys">' +
        actionKeys(a.id).map(kbd).join('') +
        '</span></li>',
    )
    .join('');

export function fillKeys() {
  for (const el of $$('kbd[data-act]')) {
    const keys = actionKeys(el.dataset.act);
    el.textContent = keys.join(' / ');
    el.hidden = !keys.length;
  }
  for (const el of $$('kbd[data-code]')) {
    el.textContent = keyLabel(el.dataset.code);
    el.hidden = !keyFree(el.dataset.code);
  }
  for (const el of $$('[data-legend]')) el.innerHTML = keyLegendHtml();
  for (const el of $$('[data-keytable]')) el.innerHTML = keyTableHtml();
}

export function renderKeys() {
  fillKeys();
  const box = $('keys');
  box.innerHTML = '';
  for (const a of usedActions()) {
    const row = document.createElement('div');
    const b = document.createElement('button');
    const name = document.createElement('span');
    name.textContent = tx(a.de, a.en);
    row.appendChild(name);
    b.textContent = INPUT.map[a.id]
      .filter((c) => !/^(Pad|Touch):/.test(c))
      .map(keyLabel)
      .join(' / ');
    b.title = tx('Neue Taste drücken', 'Press a new key');
    b.onclick = () => {
      SIM.remap = a.id;
      renderKeys();
    };
    if (SIM.remap === a.id) {
      b.textContent = tx('Taste drücken …', 'Press a key …');
      b.className = 'wait';
    }
    row.appendChild(b);
    box.appendChild(row);
  }
}
export function bindOptions() {
  const o = SIM.opt;
  const sel = [
    ['oLang', 'lang'],
    ['oFb', 'fb'],
    ['oSteer', 'steer'],
    ['oDens', 'dens'],
    ['oTrans', 'trans'],
    ['oKeyAssist', 'keyAssist'],
    ['oGfx', 'gfx'],
  ];
  const chk = [
    ['oExFb', 'exFb'],
    ['oVoice', 'voice'],
    ['oSpatialVoice', 'spatialVoice'],
    ['oLaneGuide', 'laneGuide'],
    ['oExamTyrePaths', 'examTyrePaths'],
    ['oSpeedAssist', 'speedAssist'],
    ['oTurnLook', 'turnLook'],
    ['oSound', 'sound'],
    ['oCam', 'cam'],
    ['oCamView', 'selfView'],
    ['oHands', 'hands'],
  ];
  const langCls = () => {
    document.body.className = 'lang-' + o.lang;
    document.documentElement.dataset.lang = o.lang;
  };
  langCls();
  for (const [id, k] of sel) {
    const el = $(id);
    if (!el) continue;
    el.value = o[k];
    el.onchange = () => {
      o[k] = el.value;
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
    const el = $(id);
    if (!el) continue;
    el.checked = !!o[k];
    el.onchange = () => {
      o[k] = el.checked;
      if (k === 'cam') o.htSetup = o.cam ? (o.htSetup === 'done' ? 'done' : undefined) : 'skip';
      saveOpt();
      busEmit('settingChanged', k, o[k]);
      if (k === 'cam' || k === 'selfView') camApply();
      if (k === 'sound' && audio) audio.master.gain.value = o.sound ? 1 : 0;
      if ((k === 'sound' || k === 'voice') && !o[k]) speakStop();
    };
  }
}
let camNoteState = '';
export function camNoteRender() {
  const key = INPUT.map.recenter
    .filter((c) => !/^(Pad|Touch):/.test(c))
    .map(keyLabel)
    .join(' / ');
  $('camNote').textContent =
    camNoteState === 'aktiv'
      ? tx(
          'Sicht schief? Geradeaus schauen und ' + key + ' drücken.',
          'View off-centre? Look straight ahead and press ' + key + '.',
        )
      : '';
}
export function camApply() {
  const o = SIM.opt;
  const st = (s) => {
    camNoteState = s;
    camNoteRender();
  };
  if (o.cam && !HT.on && HT.status === 'off') htStart($('cam'), st);
  else if (!o.cam && (HT.on || HT.starting || HT.stream)) {
    htStop();
    st('aus');
  }
  if ($('oCam')) $('oCam').checked = !!o.cam;
  camViewShow(!!(o.cam && o.selfView && SIM.state === 'drive'));
  $('camstat').hidden = !o.cam;
}
