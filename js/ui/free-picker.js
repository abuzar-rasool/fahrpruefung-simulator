import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { busEmit, busOn } from '../core/events.js';
import { loadProgress, nextOpenLesson, skillStatus, topicSkill } from '../core/learning.js';
import { LESSONS } from '../data/lessons.js';
import { EX } from '../sim/examiner.js';
import { TOPICS } from '../data/topics.js';
import { enoughPlaces, minutesFor } from '../core/topic-round.js';
import { placesFor } from '../sim/topic-places.js';
import { roamSpot, spotStillThere } from '../sim/roam.js';
import { discoverSpots } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, $$, bi } from './dom.js';
import { forgetHints, junctionYears, practiceJunctions } from './hotspots.js';
import { factsLine } from './junction-practice.js';
import { MODES, ROAM_NAME } from './modes.js';
import { keepSeedOnce, newTownGate, startPracticeDrive, townPending } from './seedui.js';
import { bindSpotMap, openSpotMap, showOnMap } from './spot-map.js';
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

const ROAM = {
  id: 'spot:roam',
  roam: true,
  name: ROAM_NAME,
  note: [
    'Wähle auf der Karte, wo du startest und in welche Richtung.',
    'Choose on the map where you start and which way.',
  ],
};
const ASK = ['Was möchtest du üben?', 'What do you want to practise?'];
const ASK_ROAM = ['Wo möchtest du starten?', 'Where do you want to start?'];
const GO = ['Übung starten', 'Start exercise'];
const GO_ROAM = ['Hier losfahren', 'Start here'];

const PICK = { items: [], chosen: null, fromPause: false, roamStart: null };
const LAST_START = new Map();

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

export function practiceItems({ roamStart = null, spots, junctions = [], topicPlaces = {}, hasRoute, progress }) {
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
    { ...ROAM, spot: roamStart },
    ...grouped(topics, TOPIC_GROUP),
    ...(topics.length ? grouped(single, SINGLE_GROUP) : single),
    ...(real.length ? grouped(real, junctionGroup()) : []),
  ];
}

const currentDrive = () => [
  SIM.lesson?.topic && 'topic:' + SIM.lesson.topic,
  SIM.lesson && 'lesson:' + SIM.lesson.id,
  SIM.freeSpot && 'spot:' + SIM.freeSpot.id,
  SIM.mode === 'train' && ROUTE.id,
];

const nextPractice = (items, progress) => [
  progress.lastFaultLesson && 'lesson:' + progress.lastFaultLesson,
  items.find((item) => item.topicId && !item.status)?.id,
  'lesson:' + nextOpenLesson(progress),
  items.find((item) => !item.roam)?.id,
];

function firstChoice(items, progress, practise) {
  const wanted = SIM.state === 'pause' ? currentDrive() : practise ? nextPractice(items, progress) : [];
  for (const id of wanted) {
    const item = items.find((i) => i.id === id);
    if (item) return item;
  }
  return items.find((i) => i.id === ROAM.id);
}

function firstStart() {
  const wanted = [SIM.state === 'pause' && SIM.freeSpot?.roam && SIM.freeSpot, LAST_START.get(MAP.town)];
  const known = wanted.find((spot) => spot && spotStillThere(MAP, spot));
  if (known) return known;
  const centre = MAP.edges[START.edge].poly.at(START.s);
  return roamSpot(MAP, centre.x, centre.z);
}

function startAt(spot) {
  PICK.roamStart = spot;
  LAST_START.set(MAP.town, spot);
  const item = PICK.items.find((i) => i.id === ROAM.id);
  item.spot = spot;
  choose(item);
}

function mapNote(item) {
  if (!item?.roam) return ['Oder tippe auf eine Straße, um frei zu fahren.', 'Or pick a street for a free drive.'];
  const { de, en, oneway, turnable } = item.spot;
  if (turnable) return [de, en];
  return oneway
    ? [de + '. Einbahnstraße, nur diese Richtung.', en + '. One-way street, this direction only.']
    : [de + '. Andersherum geht es nicht weiter.', en + '. The road does not go on the other way.'];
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
  const [noteDe, noteEn] = mapNote(item).map(escHtml);
  $('spotMapTip').innerHTML = item?.roam ? `<strong>${bi(noteDe, noteEn)}</strong>` : bi(noteDe, noteEn);
  $('bSpotTurn').hidden = !item?.roam || !item.spot.turnable;
  const go = item?.roam ? GO_ROAM : GO;
  $('spotGoBtn').innerHTML = bi(go[0], go[1]);
  $('spotGoBtn').disabled = !item;
  const others = PICK.items.flatMap((i) => (i.spot && i !== item && !i.roam ? i.spot : []));
  showOnMap({
    places: item?.places || (item?.roam ? [] : others),
    spot: item?.places ? null : item?.spot,
    roam: !!item?.roam,
    autobahn: !!item?.roam || item?.topicId === 'autobahn',
  });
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
    if (PICK.fromPause && EX.phase !== 'done' && (!item.roam || SIM.mode === 'free')) {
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
    roamStart: PICK.roamStart,
    spots,
    junctions: practiceJunctions(),
    topicPlaces: Object.fromEntries(TOPICS.map(({ id }) => [id, placesFor(MAP, id, START)])),
    hasRoute: !!MAP.route?.length,
    progress,
  });
  $('spotList').innerHTML = PICK.items.map(rowHtml).join('');
}

function addJunctions() {
  if ($('freeSpot').hidden || $('spotList').hidden) return;
  const { chosen } = PICK;
  const inList = $('spotList').contains(document.activeElement);
  fillList(loadProgress());
  choose(PICK.items.find((item) => item.id === chosen?.id) || null);
  const row = inList && $('spotList').querySelector('[aria-checked="true"]');
  if (row instanceof HTMLElement) row.focus({ preventScroll: true });
}

export function openFreePicker({ fromPause = false, practise = false } = {}) {
  if (!fromPause && townPending()) {
    newTownGate(practise ? 'practice' : 'picker');
    return;
  }
  PICK.fromPause = fromPause;
  PICK.roamStart = firstStart();
  const progress = loadProgress();
  const roamOnly = !fromPause && !practise;
  if (roamOnly) PICK.items = [{ ...ROAM, spot: PICK.roamStart }];
  else fillList(progress);
  $('spotList').hidden = roamOnly;
  $('freeSpot').classList.toggle('roamOnly', roamOnly);
  openDialog($('freeSpot'));
  openSpotMap();
  $(fromPause ? 'pause' : 'menu').hidden = true;
  for (const id of ['settings', 'help', 'town']) $(id).hidden = true;
  $('spotList').scrollTop = 0;
  const first = firstChoice(PICK.items, progress, practise);
  const ask = first.roam ? ASK_ROAM : ASK;
  $('spotT').innerHTML = bi(ask[0], ask[1]);
  choose(first);
  const row = roamOnly ? $('spotGoBtn') : $('spotList').querySelector('[aria-checked="true"]');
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
  bindSpotMap(startAt);
  busOn('factsReady', addJunctions);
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
