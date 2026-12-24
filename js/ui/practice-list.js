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
import { discoverSpots, mapBounds } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import { practiceStart } from '../sim/place-spots.js';
import { openDialog } from './dialog.js';
import { $, $$, bi } from './dom.js';
import { forgetHints, junctionYears, practiceJunctions } from './hotspots.js';
import { factsLine } from './junction-practice.js';
import { bindPickList, checkRow } from './pick-list.js';
import { placeName } from './places.js';
import { currentPlace, goToPlace, keepSeedOnce, startPracticeDrive, townChoice } from './seedui.js';
import { makeMap } from './spot-map.js';
import { NB } from './verdict.js';

const EXTRA_SPOTS = ['roundabout', 'zebra', 'land'];
const ANYWHERE = ['first-drive', 'pull-out'];
const STATUS = {
  practised: ['geübt', 'practised'],
  mastered: ['sicher', 'confident'],
  review: ['nochmal üben', 'practise again'],
};
const TOPIC_GROUP = {
  title: ['Nach Thema', 'By topic'],
  note: [
    'Du fährst mehrere echte Stellen nacheinander, jedes Mal andere.',
    'You drive several real places one after the other, different ones each time.',
  ],
};
const SINGLE_GROUP = { title: ['Einzeln üben', 'One exercise at a time'] };

const PICK = { items: [], chosen: null, fromPause: false };
let map = null;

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

export function practiceItems({ spots, junctions = [], topicPlaces = {}, progress }) {
  const topics = TOPICS.flatMap((topic) => {
    const places = topicPlaces[topic.id] || [];
    return enoughPlaces(places) ? [topicRow(topic, places, progress)] : [];
  });
  const spotOf = (id) => spots.find((s) => s.id === id) || null;
  const lessons = LESSONS.filter((l) => ANYWHERE.includes(l.id) || spotOf(l.spot)).map((l) => ({
    id: 'lesson:' + l.id,
    lessonId: l.id,
    name: l.onboarding ? ['Erste Fahrt wiederholen', 'Repeat the first drive'] : [l.de, l.en],
    minutes: l.minutes,
    status: STATUS[skillStatus(progress, l.id)] || null,
    spot: spotOf(l.spot) || spotOf(l.fallbackSpot),
    last: !!l.onboarding,
  }));
  const extra = EXTRA_SPOTS.map(spotOf)
    .filter(Boolean)
    .map((s) => ({ id: 'spot:' + s.id, name: [s.de, s.en], spot: s }));
  const single = [...lessons.filter((l) => !l.last), ...extra, ...lessons.filter((l) => l.last)];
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

const currentDrive = () => [
  SIM.lesson?.topic && 'topic:' + SIM.lesson.topic,
  SIM.lesson && 'lesson:' + SIM.lesson.id,
  SIM.freeSpot && 'spot:' + SIM.freeSpot.id,
];

const nextPractice = (items, progress) => [
  progress.lastFaultLesson && 'lesson:' + progress.lastFaultLesson,
  items.find((item) => item.topicId && !item.status)?.id,
  'lesson:' + nextOpenLesson(progress),
];

function firstChoice(items, progress) {
  const wanted = [...(SIM.state === 'pause' ? currentDrive() : []), ...nextPractice(items, progress)];
  for (const id of wanted) {
    const item = items.find((i) => i.id === id);
    if (item) return item;
  }
  return items[0];
}

const itemWith = (id) => PICK.items.find((item) => item.id === id);

function pinsFor(item) {
  if (item?.places) return item.places.map(({ x, z }) => ({ x, z }));
  return PICK.items.flatMap(({ id, spot }) => (spot && id !== item?.id ? { x: spot.x, z: spot.z, id } : []));
}

function choose(item) {
  PICK.chosen = item;
  checkRow(
    $('spotList'),
    $$('#spotList .pickRow').find((row) => row.dataset.item === item?.id),
  );
  $('spotGoBtn').disabled = !item;
  map.show({ pins: pinsFor(item), spot: item?.places ? null : item?.spot, fast: item?.topicId === 'autobahn' });
  map.whole();
}

function launch() {
  const item = PICK.chosen;
  if (!item) return;
  uiSfx('confirm');
  $('freeSpot').hidden = true;
  if (item.topicId) {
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
  const start = practiceStart(currentPlace());
  PICK.items = practiceItems({
    spots: discoverSpots(MAP, START).filter((s) => !s.hidden),
    junctions: practiceJunctions(),
    topicPlaces: Object.fromEntries(TOPICS.map(({ id }) => [id, placesFor(MAP, id, start)])),
    progress,
  });
  $('spotList').innerHTML = PICK.items.map(rowHtml).join('');
}

function addJunctions() {
  if ($('freeSpot').hidden) return;
  const { chosen } = PICK;
  const inList = $('spotList').contains(document.activeElement);
  fillList(loadProgress());
  choose(itemWith(chosen?.id) || null);
  const row = inList && $('spotList').querySelector('[aria-checked="true"]');
  if (row instanceof HTMLElement) row.focus({ preventScroll: true });
}

function placeHere() {
  const place = currentPlace();
  return place ? [place.de, place.en] : placeName(townChoice());
}

export function openPractice() {
  const fromPause = SIM.state === 'pause';
  if (!fromPause && goToPlace('practice')) return;
  PICK.fromPause = fromPause;
  const progress = loadProgress();
  fillList(progress);
  const [placeDe, placeEn] = placeHere().map(escHtml);
  $('spotNear').innerHTML = bi(placeDe, placeEn);
  openDialog($('freeSpot'));
  for (const id of ['menu', 'pause', 'settings', 'help', 'start']) $(id).hidden = true;
  map.open({ roads: MAP.edgeList, bounds: mapBounds(MAP) });
  $('spotList').scrollTop = 0;
  choose(firstChoice(PICK.items, progress));
  const row = $('spotList').querySelector('[aria-checked="true"]');
  if (row instanceof HTMLElement) row.focus({ preventScroll: true });
  uiSfx('whoosh');
}

export function closePractice() {
  $('freeSpot').hidden = true;
  $(PICK.fromPause && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
}

export function bindPractice() {
  map = makeMap({
    canvas: $('spotMap'),
    zoomIn: $('bMapIn'),
    zoomOut: $('bMapOut'),
    onPin: (id) => id && choose(itemWith(id)),
  });
  busOn('factsReady', addJunctions);
  bindPickList($('spotList'), {
    choose: (row) => choose(itemWith(row.dataset.item)),
    confirm: launch,
  });
  $('spotGoBtn').addEventListener('click', launch);
  $('bSpotPlace').addEventListener('click', () => APP.openStart('practice'));
}
