import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, escHtml } from '../core/util.js';
import { busEmit, busOn } from '../core/events.js';
import { loadProgress, nextOpenLesson, skillStatus, topicSkill } from '../core/learning.js';
import { LESSONS } from '../data/lessons.js';
import { EX } from '../sim/examiner.js';
import { TOPICS } from '../data/topics.js';
import { enoughPlaces, minutesFor } from '../core/topic-round.js';
import { placesFor } from '../sim/topic-places.js';
import { discoverSpots, mapBounds, nearestRoadSpot } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, $$, bi } from './dom.js';
import { forgetHints, junctionYears, practiceJunctions } from './hotspots.js';
import { factsLine } from './junction-practice.js';
import { MODES } from './modes.js';
import { keepSeedOnce, newTownGate, startPracticeDrive, townPending } from './seedui.js';
import { NB } from './verdict.js';

const EXTRA_SPOTS = ['roundabout', 'zebra', 'land'];
const ANYWHERE = ['first-drive', 'pull-out'];
const STATUS = {
  practised: ['geübt', 'practised'],
  mastered: ['sicher', 'confident'],
  review: ['nochmal üben', 'practise again'],
};
const ROUTE = {
  id: 'route',
  name: MODES.train.name,
  note: ['Wie die Probeprüfung, aber mit Hinweisen', 'Like the mock test, but with hints'],
};

const TOPIC_GROUP = {
  title: ['Nach Thema', 'By topic'],
  note: [
    'Du fährst mehrere echte Stellen nacheinander, jedes Mal andere.',
    'You drive several real places one after the other, different ones each time.',
  ],
};
const SINGLE_GROUP = { title: ['Einzeln üben', 'One exercise at a time'] };

const PICK = { items: [], chosen: null, fromPause: false, bounds: null, tf: null };

function topicRow({ id, de, en, noteDe, noteEn }, places, progress) {
  return {
    id: 'topic:' + id,
    topicId: id,
    name: [de, en],
    minutes: minutesFor(places),
    note: [noteDe, noteEn],
    status: STATUS[skillStatus(progress, topicSkill(id))] || null,
    places,
  };
}

const grouped = (items, group) => items.map((item, i) => (i ? item : { ...item, group }));

function junctionGroup() {
  const [from, to] = junctionYears();
  return {
    title: ['Echte Kreuzungen', 'Real junctions'],
    note: [
      `Hier gab es ${from} bis ${to} Unfälle mit Verletzten. Du übst die typische Situation, keinen bestimmten Unfall.`,
      `People were injured in accidents here between ${from} and ${to}. You practise the typical situation, not one particular accident.`,
    ],
  };
}

export function practiceItems({ spots, junctions = [], topicPlaces = {}, hasRoute, progress }) {
  const topics = TOPICS.flatMap((topic) => {
    const places = topicPlaces[topic.id] || [];
    return enoughPlaces(places) ? [topicRow(topic, places, progress)] : [];
  });
  const spotOf = (id) => spots.find((s) => s.id === id) || null;
  const lessons = LESSONS.filter((l) => ANYWHERE.includes(l.id) || spotOf(l.spot)).map((l) => ({
    id: 'lesson:' + l.id,
    lessonId: l.id,
    name: l.onboarding ? ['Einführung wiederholen', 'Repeat the intro'] : [l.de, l.en],
    minutes: l.minutes,
    status: STATUS[skillStatus(progress, l.id)] || null,
    spot: spotOf(l.spot) || spotOf(l.fallbackSpot),
    last: !!l.onboarding,
  }));
  const extra = EXTRA_SPOTS.map(spotOf)
    .filter(Boolean)
    .map((s) => ({ id: 'spot:' + s.id, name: [s.de, s.en], spot: s }));
  const single = [
    ...(hasRoute ? [{ ...ROUTE, spot: spotOf('start') }] : []),
    ...lessons.filter((l) => !l.last),
    ...extra,
    ...lessons.filter((l) => l.last),
  ];
  const real = junctions.map((s) => ({
    id: 'lesson:' + s.id,
    lessonId: s.id,
    name: [s.de, s.en],
    note: factsLine(s.facts, s.scene.hint),
    status: STATUS[skillStatus(progress, s.id)] || null,
    spot: s,
  }));
  return [
    ...grouped(topics, TOPIC_GROUP),
    ...(topics.length ? grouped(single, SINGLE_GROUP) : single),
    ...(real.length ? grouped(real, junctionGroup()) : []),
  ];
}

function firstChoice(items, progress) {
  const wanted = [
    SIM.state === 'pause' && SIM.lesson?.topic && 'topic:' + SIM.lesson.topic,
    SIM.state === 'pause' && SIM.lesson && 'lesson:' + SIM.lesson.id,
    SIM.state === 'pause' && SIM.freeSpot && 'spot:' + SIM.freeSpot.id,
    progress.lastFaultLesson && 'lesson:' + progress.lastFaultLesson,
    items.find((item) => item.topicId && !item.status)?.id,
    'lesson:' + nextOpenLesson(progress),
  ];
  for (const id of wanted) {
    const item = items.find((i) => i.id === id);
    if (item) return item;
  }
  return items[0] || null;
}

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function mapView(cv) {
  const w = Math.max(1, cv.offsetWidth);
  const h = Math.max(1, cv.offsetHeight);
  const zoom = cv.getBoundingClientRect().width / w || 1;
  const dpr = Math.min(2, zoom * (window.devicePixelRatio || 1));
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const b = PICK.bounds || (PICK.bounds = mapBounds(MAP));
  const scale = Math.min(w / Math.max(1, b.maxX - b.minX), h / Math.max(1, b.maxZ - b.minZ));
  PICK.tf = {
    scale,
    ox: w / 2 - ((b.minX + b.maxX) / 2) * scale,
    oy: h / 2 - ((b.minZ + b.maxZ) / 2) * scale,
  };
  return { w, h, dpr, ...PICK.tf };
}

function drawRoads(g, view, major, autobahn = false) {
  g.beginPath();
  for (const e of MAP.edgeList) {
    if ((!autobahn && (e.kind === 'motorway' || e.kind === 'ramp')) || !e.poly || e.poly.p.length < 2) continue;
    if (['main', 'land', 'motorway', 'ramp'].includes(e.kind) !== major) continue;
    e.poly.p.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * view.scale + view.ox, p.z * view.scale + view.oy));
  }
  g.strokeStyle = token(major ? '--map-main' : '--map-street');
  g.lineWidth = major ? clamp(view.scale * 9, 2, 6) : clamp(view.scale * 6, 1, 4);
  g.stroke();
}

function drawPlace(g, view, spot, active) {
  const x = spot.x * view.scale + view.ox;
  const y = spot.z * view.scale + view.oy;
  g.beginPath();
  if (active) {
    const c = Math.cos(spot.h);
    const s = Math.sin(spot.h);
    const at = (along, right) => [x + c * along - s * right, y + s * along + c * right];
    g.moveTo(...at(15, 0));
    g.lineTo(...at(-10, 9));
    g.lineTo(...at(-5, 0));
    g.lineTo(...at(-10, -9));
    g.closePath();
  } else g.arc(x, y, 5, 0, Math.PI * 2);
  g.fillStyle = token(active ? '--brand' : '--surface');
  g.strokeStyle = token(active ? '--bg' : '--ink');
  g.lineWidth = active ? 3 : 2;
  g.stroke();
  g.fill();
}

function drawMap() {
  const cv = $('spotMap');
  if ($('freeSpot').hidden) return;
  const g = cv.getContext('2d');
  const view = mapView(cv);
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.clearRect(0, 0, view.w, view.h);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const places = PICK.chosen?.places;
  drawRoads(g, view, false);
  drawRoads(g, view, true, PICK.chosen?.topicId === 'autobahn');
  if (places) {
    for (const place of places) drawPlace(g, view, place, false);
    return;
  }
  for (const item of PICK.items) if (item.spot && item !== PICK.chosen) drawPlace(g, view, item.spot, false);
  if (PICK.chosen?.spot) drawPlace(g, view, PICK.chosen.spot, true);
}

function choose(item) {
  PICK.chosen = item;
  const rows = $$('#spotList .pickRow');
  const checked = rows.find((row) => row.dataset.item === item?.id);
  for (const row of rows) {
    row.setAttribute('aria-checked', String(row === checked));
    row.tabIndex = row === (checked || rows[0]) ? 0 : -1;
  }
  if (checked) checked.scrollIntoView({ block: 'nearest' });
  const street = item?.own ? escHtml(item.spot.street) : '';
  $('spotMapTip').innerHTML = !item?.own
    ? bi('Oder klicke auf eine Straße.', 'Or click a street.')
    : street
      ? bi('Eigener Startort: ' + street, 'Your start: ' + street)
      : bi('Eigener Startort', 'Your own start');
  $('spotGoBtn').disabled = !item;
  drawMap();
}

function launch() {
  const item = PICK.chosen;
  if (!item) return;
  uiSfx('confirm');
  $('freeSpot').hidden = true;
  if (item.id === ROUTE.id) {
    SIM.freeSpot = null;
    startPracticeDrive('train');
  } else if (item.topicId) {
    busEmit('modeSelected', 'topic');
    APP.startTopic(item.topicId);
  } else if (item.lessonId) {
    busEmit('modeSelected', 'lesson');
    APP.startLesson(item.lessonId);
  } else {
    SIM.freeSpot = item.spot;
    if (PICK.fromPause && EX.phase !== 'done') {
      forgetHints();
      APP.jumpSpot(item.spot);
      return;
    }
    keepSeedOnce();
    startPracticeDrive('free');
  }
}

const groupHtml = ({ title, note }) =>
  `<div class="pickGroup" role="presentation"><strong>${bi(title[0], title[1])}</strong>` +
  (note ? `<small>${bi(note[0], note[1])}</small>` : '') +
  '</div>';

function rowHtml(item) {
  const minutes = item.minutes
    ? ['', ''].map((_, i) => `<span class="min"> · ${item.minutes}${NB}${i ? 'min' : 'Min'}</span>`)
    : ['', ''];
  const name = item.name.map((text, i) => escHtml(text) + minutes[i]);
  return (
    (item.group ? groupHtml(item.group) : '') +
    `<button class="pickRow" type="button" role="radio" aria-checked="false" data-item="${escHtml(item.id)}">` +
    `<span class="ml"><strong>${bi(name[0], name[1])}</strong>` +
    (item.note ? `<small>${bi(item.note[0], item.note[1])}</small>` : '') +
    '</span>' +
    (item.status ? `<span class="state">${bi(item.status[0], item.status[1])}</span>` : '') +
    '</button>'
  );
}

function fillList(progress) {
  const spots = discoverSpots(MAP, START).filter((s) => !s.hidden);
  PICK.items = practiceItems({
    spots,
    junctions: practiceJunctions(),
    topicPlaces: Object.fromEntries(TOPICS.map(({ id }) => [id, placesFor(MAP, id, START)])),
    hasRoute: !!MAP.route?.length,
    progress,
  });
  $('spotList').innerHTML = PICK.items.map(rowHtml).join('');
}

function addJunctions() {
  if ($('freeSpot').hidden) return;
  const { chosen } = PICK;
  const inList = $('spotList').contains(document.activeElement);
  fillList(loadProgress());
  choose(chosen?.own ? chosen : PICK.items.find((item) => item.id === chosen?.id) || null);
  const row = inList && $('spotList').querySelector('[aria-checked="true"]');
  if (row instanceof HTMLElement) row.focus({ preventScroll: true });
}

export function openFreePicker({ fromPause = false } = {}) {
  if (!fromPause && townPending()) {
    newTownGate('picker');
    return;
  }
  PICK.fromPause = fromPause;
  PICK.bounds = null;
  const progress = loadProgress();
  fillList(progress);
  openDialog($('freeSpot'));
  $(fromPause ? 'pause' : 'menu').hidden = true;
  for (const id of ['settings', 'help', 'town']) $(id).hidden = true;
  $('spotList').scrollTop = 0;
  choose(firstChoice(PICK.items, progress));
  const row = $('spotList').querySelector('[aria-checked="true"]');
  if (row instanceof HTMLElement) row.focus({ preventScroll: true });
  uiSfx('whoosh');
}

export function closeFreePicker() {
  if ($('freeSpot').hidden) return;
  $(PICK.fromPause && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
  closeDialog($('freeSpot'));
}

const itemOf = (row) => PICK.items.find((item) => item.id === row?.dataset.item);

function listKey(ev) {
  const rows = $$('#spotList .pickRow');
  const at = rows.indexOf(document.activeElement);
  if (at < 0) return;
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[ev.key];
  if (step) {
    ev.preventDefault();
    const row = rows[(at + step + rows.length) % rows.length];
    choose(itemOf(row));
    row.focus({ preventScroll: true });
    uiSfx('hover');
  } else if (ev.key === 'Enter' && !ev.repeat) {
    ev.preventDefault();
    choose(itemOf(rows[at]));
    launch();
  }
}

export function bindFreePicker() {
  const cv = $('spotMap');
  cv.addEventListener('click', (ev) => {
    if (!PICK.tf) return;
    const r = cv.getBoundingClientRect();
    const zoom = r.width / cv.offsetWidth;
    const x = ((ev.clientX - r.left) / zoom - PICK.tf.ox) / PICK.tf.scale;
    const z = ((ev.clientY - r.top) / zoom - PICK.tf.oy) / PICK.tf.scale;
    const spot = nearestRoadSpot(MAP, x, z);
    if (!spot) return;
    uiSfx('select');
    choose({ id: 'own', own: true, name: [spot.de, spot.en], spot });
  });
  busOn('factsReady', addJunctions);
  new ResizeObserver(drawMap).observe(cv);
  $('spotList').addEventListener('keydown', listKey);
  $('spotList').addEventListener('click', (ev) => {
    const row = ev.target instanceof Element ? ev.target.closest('.pickRow') : null;
    if (!(row instanceof HTMLElement)) return;
    uiSfx('select');
    choose(itemOf(row));
  });
  $('bSpotBack').addEventListener('click', () => {
    uiSfx('back');
    closeFreePicker();
  });
  $('spotGoBtn').addEventListener('click', launch);
  $('bPauseSpot').addEventListener('click', () => openFreePicker({ fromPause: true }));
}
