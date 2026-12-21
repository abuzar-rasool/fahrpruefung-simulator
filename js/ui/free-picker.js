import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, escHtml } from '../core/util.js';
import { discoverSpots, mapBounds, nearestRoadSpot, randomSpot } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import { $, $$, bi, tx } from './dom.js';
import { keepSeedOnce, newTownGate, startPracticeDrive, townPending } from './seedui.js';

const PICK = {
  spots: [],
  chosen: null,
  fromPause: false,
  bounds: null,
  tf: null,
};

function drawMap() {
  const cv = $('spotMap');
  if (!cv) return;
  const g = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  g.fillStyle = '#0f1621';
  g.fillRect(0, 0, W, H);
  const b = PICK.bounds || (PICK.bounds = mapBounds(MAP));
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanZ = Math.max(1, b.maxZ - b.minZ);
  const pad = 22;
  const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanZ);
  const ox = (W - spanX * scale) / 2 - b.minX * scale;
  const oy = (H - spanZ * scale) / 2 - b.minZ * scale;
  PICK.tf = { scale, ox, oy };
  const toX = (x) => x * scale + ox;
  const toY = (z) => z * scale + oy;

  for (const pass of [0, 1]) {
    g.beginPath();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = pass ? '#3a4b63' : '#202b3b';
    g.lineWidth = pass ? Math.max(2, Math.min(4.5, scale * 5.5)) : Math.max(1.2, Math.min(2.6, scale * 3.2));
    for (const e of MAP.edgeList) {
      if (e.kind === 'motorway' || e.kind === 'ramp' || !e.poly) continue;
      const major = e.kind === 'main' || e.kind === 'land';
      if ((major ? 1 : 0) !== pass) continue;
      const pts = e.poly.p;
      if (pts.length < 2) continue;
      g.moveTo(toX(pts[0].x), toY(pts[0].z));
      for (let i = 1; i < pts.length; i++) g.lineTo(toX(pts[i].x), toY(pts[i].z));
    }
    g.stroke();
  }

  for (const s of PICK.spots) {
    const active = PICK.chosen && PICK.chosen.id === s.id && PICK.chosen.edgeId === s.edgeId;
    if (active) continue;
    const sx = toX(s.x);
    const sy = toY(s.z);
    g.beginPath();
    g.arc(sx, sy, 6, 0, Math.PI * 2);
    g.fillStyle = '#1b2636';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#7ea3cc';
    g.stroke();
  }

  if (PICK.chosen) {
    const s = PICK.chosen;
    const sx = toX(s.x);
    const sy = toY(s.z);
    g.beginPath();
    g.arc(sx, sy, 14, 0, Math.PI * 2);
    g.fillStyle = 'rgba(142, 197, 255, 0.24)';
    g.fill();
    g.beginPath();
    g.arc(sx, sy, 7.5, 0, Math.PI * 2);
    g.fillStyle = '#8ec5ff';
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = '#09111a';
    g.stroke();
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(s.h) * 16, sy + Math.sin(s.h) * 16);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5;
    g.stroke();
  }
}

function updateSelected() {
  const s = PICK.chosen;
  for (const btn of $$('#spotList .spotCard'))
    btn.setAttribute('aria-checked', String(!!s && btn.dataset.spot === s.id));
  if ($('spotChosenTitle')) {
    const street = s && s.street && s.street !== s.de ? ' · ' + s.street : '';
    $('spotChosenTitle').innerHTML = s
      ? bi(escHtml(s.de + street), escHtml(s.en + street)) +
        ' <span class="spotLim">' +
        escHtml(String(s.limit || 50)) +
        '</span>'
      : '';
  }
  if ($('spotChosenTip')) $('spotChosenTip').innerHTML = s ? bi(escHtml(s.tipDe), escHtml(s.tipEn)) : '';
  if ($('spotGoBtn'))
    $('spotGoBtn').innerHTML =
      s && s.mode === 'train'
        ? bi('Prüfungsstrecke starten', 'Start guided route')
        : PICK.fromPause
          ? bi('Hierher springen', 'Jump here')
          : bi('Hier starten', 'Start here');
  drawMap();
}

function selectSpot(spot) {
  PICK.chosen = spot;
  updateSelected();
}

function launchSpot(spot) {
  const chosen = spot || PICK.chosen;
  $('freeSpot').hidden = true;
  if (chosen && chosen.mode === 'train') {
    SIM.freeSpot = null;
    startPracticeDrive('train');
    return;
  }
  SIM.freeSpot = chosen || null;
  if (PICK.fromPause && APP.jumpSpot && chosen) {
    APP.jumpSpot(chosen);
    return;
  }
  keepSeedOnce();
  startPracticeDrive('free');
}

function renderList() {
  const list = $('spotList');
  if (!list) return;
  list.innerHTML = PICK.spots
    .map(
      (s) =>
        '<button class="spotCard" type="button" role="radio" aria-checked="false" data-spot="' +
        escHtml(s.id) +
        '" data-sfx="select"><span class="spotIc" aria-hidden="true">' +
        escHtml(s.icon) +
        '</span><span class="spotTxt"><b>' +
        bi(escHtml(s.de), escHtml(s.en)) +
        '<i class="spotLim">' +
        escHtml(String(s.limit || 50)) +
        '</i></b><small>' +
        bi(escHtml(s.tipDe), escHtml(s.tipEn)) +
        '</small>' +
        (s.street ? '<em class="spotStreet">' + escHtml(s.street) + '</em>' : '') +
        '</span></button>',
    )
    .join('');
  for (const btn of $$('#spotList .spotCard')) {
    const spot = PICK.spots.find((x) => x.id === btn.dataset.spot);
    btn.addEventListener('click', () => {
      if (PICK.chosen && PICK.chosen.id === spot.id) {
        uiSfx('confirm');
        launchSpot(spot);
      } else {
        selectSpot(spot);
      }
    });
    btn.addEventListener('dblclick', () => {
      uiSfx('confirm');
      launchSpot(spot);
    });
  }
}

function guidedSpot(base) {
  if (!MAP.route || !MAP.route.length || !base) return null;
  return {
    ...base,
    id: 'guided',
    mode: 'train',
    icon: '★',
    de: 'Prüfungsstrecke mit Hilfen',
    en: 'Guided test route',
    tipDe: 'Komplette Prüfungsstrecke ab TÜV mit Navi, Tempolimit und Regel-Tipps.',
    tipEn: 'Full exam route from the test centre with sat-nav, speed limit and rule tips.',
  };
}

export function openFreePicker({ fromPause = false } = {}) {
  if (!fromPause && townPending()) {
    newTownGate('picker');
    return;
  }
  PICK.fromPause = fromPause;
  PICK.bounds = null;
  const discovered = discoverSpots(MAP, START).filter((s) => !s.hidden);
  const startBase = discovered.find((s) => s.id === 'start');
  const guided = guidedSpot(startBase);
  PICK.spots = guided ? [guided, ...discovered.filter((s) => s.id !== 'start')] : discovered;
  const current = SIM.freeSpot && PICK.spots.find((s) => s.id === SIM.freeSpot.id);
  const defaultSpot = current || PICK.spots[0] || null;
  PICK.chosen = defaultSpot;
  $(fromPause ? 'pause' : 'menu').hidden = true;
  for (const id of ['settings', 'help', 'town']) if ($(id)) $(id).hidden = true;
  $('freeSpot').hidden = false;
  renderList();
  updateSelected();
  uiSfx('whoosh');
  const first = $('spotGoBtn') || $('spotList')?.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}

export function closeFreePicker() {
  if (!$('freeSpot') || $('freeSpot').hidden) return;
  $('freeSpot').hidden = true;
  $(PICK.fromPause && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
}

export function bindFreePicker() {
  const cv = $('spotMap');
  if (cv) {
    cv.addEventListener('click', (ev) => {
      if (!PICK.tf) return;
      const r = cv.getBoundingClientRect();
      const px = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * cv.width, 0, cv.width);
      const py = clamp(((ev.clientY - r.top) / Math.max(1, r.height)) * cv.height, 0, cv.height);
      const wx = (px - PICK.tf.ox) / PICK.tf.scale;
      const wz = (py - PICK.tf.oy) / PICK.tf.scale;
      const spot = nearestRoadSpot(MAP, wx, wz);
      if (spot) {
        uiSfx('select');
        selectSpot(spot);
      }
    });
  }
  if ($('bSpotBack'))
    $('bSpotBack').addEventListener('click', () => {
      uiSfx('back');
      closeFreePicker();
    });
  if ($('spotGoBtn'))
    $('spotGoBtn').addEventListener('click', () => {
      uiSfx('confirm');
      launchSpot(PICK.chosen);
    });
  if ($('spotRndBtn'))
    $('spotRndBtn').addEventListener('click', () => {
      const spot = randomSpot(MAP, PICK.chosen?.edgeId);
      if (spot) {
        uiSfx('select');
        selectSpot(spot);
      }
    });
  if ($('bPauseSpot')) $('bPauseSpot').addEventListener('click', () => openFreePicker({ fromPause: true }));
  if ($('spotMapTip'))
    $('spotMapTip').textContent = tx(
      'Klicke auf eine beliebige Straße auf der Karte, um dort zu starten.',
      'Click any street on the map to start right there.',
    );
}
