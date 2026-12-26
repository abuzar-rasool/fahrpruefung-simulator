import { HELP_LEVELS, SIM } from '../core/state.js';
import { ACTIONS, CLUSTERS, INPUT, inputLoadMap, keyUnused, keyWorks, useLayout } from '../input/controls.js';
import { HT, htStart, htStop } from '../input/headtrack.js';
import { audio, speakStop } from '../audio/sound.js';
import { $, $$, $1, bi, langFromBrowser, tx } from './dom.js';
import { escHtml } from '../core/util.js';
import { camInUse } from './camrules.js';
import { camViewShow } from './camview.js';
import { busEmit } from '../core/events.js';
import { conditionsDefaultOnce } from '../core/conditions.js';
import { driverView } from '../render/driver-view.js';

const REMAP = { clash: null, drawing: false };
const GAIN_NORMAL = 4;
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
function ownViewOnly(saved) {
  if ('fovUser' in saved) {
    if (!saved.fovUser) saved.fov = null;
    saved.seatH ||= null;
    saved.seatX ||= null;
    delete saved.fovUser;
  }
  for (const k of ['seatH', 'seatX', 'fov']) if (!Number.isFinite(saved[k])) saved[k] = null;
}
export function loadOpt() {
  let saved = {};
  try {
    const v = JSON.parse(localStorage.getItem('fahrsim') || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) saved = v;
  } catch (e) {}
  ownViewOnly(saved);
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
  if (!camInUse(SIM.opt)) SIM.opt.cam = false;
  if (typeof SIM.opt.brakeReverse !== 'boolean') SIM.opt.brakeReverse = true;
  inputLoadMap(SIM.opt.keys, SIM.opt.layout);
}
export function saveOpt() {
  SIM.opt.layout = INPUT.layout;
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
const actionKeys = (id) => [...new Set((INPUT.map[id] ? ownKeys(id) : []).map(keyLabel))];

const kbd = (label) => '<kbd>' + escHtml(label) + '</kbd>';
const firstKeys = (ids) => ids.map((id) => actionKeys(id)[0]).filter(Boolean);
function keyLegendHtml() {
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
  if (!manual)
    rows.push(
      SIM.opt.brakeReverse
        ? [
            firstKeys(['brake']),
            'Rückwärts: im Stand neu drücken und halten',
            'Reverse: when stopped, press again and hold',
          ]
        : [firstKeys(['gear']), 'Rückwärtsgang', 'Reverse'],
    );
  if (INPUT.lookKeys)
    rows.push([firstKeys(['shR']), 'Nach hinten schauen (im R-Gang)', 'Look behind you (in reverse)']);
  if (!manual && keyUnused('KeyC')) rows.push([[keyLabel('KeyC')], 'Tempo halten', 'Hold speed']);
  return rows
    .filter(([keys]) => keys.length)
    .map(([keys, de, en]) => '<li><span class="legKeys">' + keys.map(kbd).join('') + '</span>' + bi(de, en) + '</li>')
    .join('');
}

const usedActions = () => ACTIONS.filter((a) => keyWorks(a.id));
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
    el.hidden = !keyUnused(el.dataset.code);
  }
  for (const el of $$('[data-legend]')) el.innerHTML = keyLegendHtml();
  for (const el of $$('[data-keytable]')) el.innerHTML = keyTableHtml();
}

const actionName = (id) => {
  const action = ACTIONS.find((a) => a.id === id);
  return action ? [action.de, action.en] : ['', ''];
};
const keyNote = (de, en) => '<small role="status">' + bi(de, en) + '</small>';

function keyRowHtml({ id, de, en }) {
  const name = '<strong>' + bi(de, en) + '</strong>';
  if (REMAP.clash?.id === id) {
    const key = escHtml(keyLabel(REMAP.clash.code));
    const other = actionName(REMAP.clash.other);
    return (
      '<span class="ml">' +
      name +
      keyNote(key + ' ist schon für „' + other[0] + '“ belegt.', key + ' is already used for “' + other[1] + '”.') +
      '</span><span class="keyAsk"><button class="btn" type="button" data-swap="' +
      id +
      '">' +
      bi('Tauschen', 'Swap') +
      '</button><button class="btn text" type="button" data-keep="' +
      id +
      '">' +
      bi('Abbrechen', 'Cancel') +
      '</button></span>'
    );
  }
  const waiting = SIM.remap === id;
  const change = tx('Taste für „' + de + '“ ändern', 'Change the key for “' + en + '”');
  return (
    '<span class="ml">' +
    name +
    (waiting ? keyNote('Drücke eine Taste für „' + de + '“.', 'Press a key for “' + en + '”.') : '') +
    '</span><button class="keyBtn' +
    (waiting ? ' wait' : '') +
    '" type="button" data-remap="' +
    id +
    '" aria-label="' +
    escHtml(change) +
    '">' +
    (waiting ? '…' : actionKeys(id).map(kbd).join('')) +
    '</button>'
  );
}

const GROUPS = [
  ['drive', 'Fahren', 'Driving'],
  ['look', 'Umschauen und blinken', 'Looking and signals'],
  ['car', 'Auto und Ansagen', 'Car and instructions'],
];
const groupHtml = ([group, de, en]) =>
  '<h2>' +
  bi(de, en) +
  '</h2>' +
  usedActions()
    .filter((action) => action.group === group)
    .map((action) => '<div class="setRow">' + keyRowHtml(action) + '</div>')
    .join('');

const keyPad = ({ gas, left, brake, right }) => [gas, left, brake, right].map(keyLabel);
function layoutHtml(name) {
  const hand = CLUSTERS[name];
  const other = name === 'arrows' ? CLUSTERS.wasd : CLUSTERS.arrows;
  const caps = keyPad(hand);
  const letters = caps.join(' ');
  const looks = [other.left, other.gas, other.right].map(keyLabel).join(' ');
  const title = name === 'arrows' ? bi('Pfeiltasten', 'Arrow keys') : escHtml(letters);
  return (
    '<button class="choice layout" type="button" data-layout="' +
    name +
    '" aria-pressed="' +
    (INPUT.layout === name) +
    '"><span class="keyPad" aria-hidden="true">' +
    caps.map(kbd).join('') +
    '</span><span class="layoutText"><strong>' +
    title +
    '</strong>' +
    (INPUT.lookKeys ? '<small>' + bi('Umschauen: ', 'Look around: ') + escHtml(looks) + '</small>' : '') +
    '</span></button>'
  );
}

export function chooseLayout(name) {
  useLayout(name);
  saveOpt();
  renderKeys();
}

export function renderKeys() {
  fillKeys();
  REMAP.drawing = true;
  $('layouts').innerHTML = Object.keys(CLUSTERS).map(layoutHtml).join('');
  $('keysOwn').hidden = INPUT.layout !== 'own';
  $('keys').innerHTML = GROUPS.map(groupHtml).join('');
  REMAP.drawing = false;
}

function keyFocus(selector) {
  renderKeys();
  $('keys').querySelector(selector)?.focus({ preventScroll: true });
}

function assignKey(id, code) {
  const old = ownKeys(id);
  for (const other in INPUT.map)
    if (other !== id && INPUT.map[other].includes(code))
      INPUT.map[other] = INPUT.map[other].filter((k) => k !== code).concat(old.length ? [old[0]] : []);
  INPUT.map[id] = [code, 'Pad:' + id, 'Touch:' + id];
  INPUT.layout = 'own';
  saveOpt();
}

export function remapCancel() {
  if (!SIM.remap && !REMAP.clash) return;
  SIM.remap = null;
  REMAP.clash = null;
  renderKeys();
}

export function remapKey(code) {
  const id = SIM.remap;
  SIM.remap = null;
  const other = Object.keys(INPUT.map).find((k) => k !== id && INPUT.map[k].includes(code));
  if (code !== 'Escape' && other) {
    REMAP.clash = { id, code, other };
    keyFocus('[data-swap]');
    return;
  }
  if (code !== 'Escape') assignKey(id, code);
  keyFocus('[data-remap="' + id + '"]');
}

function bindLayouts() {
  const choose = (name) => {
    SIM.remap = null;
    REMAP.clash = null;
    chooseLayout(name);
    busEmit('settingChanged', 'layout', name || 'reset');
  };
  $('layouts').addEventListener('click', (ev) => {
    const name = ev.target instanceof Element ? ev.target.closest('button')?.dataset.layout : null;
    if (!name) return;
    choose(name);
    $('layouts')
      .querySelector('[data-layout="' + name + '"]')
      .focus({ preventScroll: true });
  });
  $('bKeysReset').addEventListener('click', () => choose(null));
}

function bindKeyList() {
  const box = $('keys');
  box.addEventListener('click', (ev) => {
    const button = ev.target instanceof Element ? ev.target.closest('button') : null;
    if (!button) return;
    const { remap, swap, keep } = button.dataset;
    const clash = REMAP.clash;
    REMAP.clash = null;
    if (swap && clash) assignKey(clash.id, clash.code);
    SIM.remap = remap || null;
    keyFocus('[data-remap="' + (remap || swap || keep) + '"]');
  });
  box.addEventListener('focusout', () => {
    if (!REMAP.drawing && SIM.remap) remapCancel();
  });
}

const percent = (v) => Math.round(v * 100) + '\u00a0%';
const centimetres = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '\u00a0cm';
const VALUES = {
  oSens: percent,
  oGain: (v) => percent(v / GAIN_NORMAL),
  oSeatH: centimetres,
  oSeatX: centimetres,
  oFov: (v) => v + '°',
};
function showValue(id) {
  const out = $1('[data-value="' + id + '"]');
  if (out) out.textContent = VALUES[id](+$(id).value);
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
    ['oCarMotion', 'carMotion'],
    ['oSound', 'sound'],
    ['oCam', 'cam'],
    ['oCamView', 'selfView'],
    ['oHands', 'hands'],
    ['oBrakeReverse', 'brakeReverse'],
  ];
  const langCls = () => {
    document.body.className = 'lang-' + o.lang;
    document.documentElement.dataset.lang = o.lang;
  };
  langCls();
  bindLayouts();
  bindKeyList();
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
    const show = () => {
      $(id).value = { ...o, ...driverView(o, window.innerWidth / window.innerHeight) }[k];
      showValue(id);
    };
    show();
    if (o[k] != null) o[k] = +$(id).value;
    window.addEventListener('resize', show);
    $(id).oninput = () => {
      o[k] = +$(id).value;
      showValue(id);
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
      if (k === 'cam' && o.cam && o.htSetup !== 'done' && SIM.state === 'menu') {
        busEmit('cameraSetup');
        return;
      }
      if (k === 'cam') o.htSetup = o.cam ? 'done' : 'skip';
      saveOpt();
      busEmit('settingChanged', k, o[k]);
      if (k === 'cam' || k === 'selfView') camApply();
      if (k === 'brakeReverse') fillKeys();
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
  if (camInUse(o) && !HT.on && HT.status === 'off') htStart($('cam'), st);
  else if (!o.cam && (HT.on || HT.starting || HT.stream)) {
    htStop();
    st('aus');
  }
  if ($('oCam')) $('oCam').checked = !!o.cam;
  camViewShow(!!(o.cam && o.selfView && SIM.state === 'drive'));
  $('camstat').hidden = !o.cam;
}
