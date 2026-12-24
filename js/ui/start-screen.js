import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { busEmit } from '../core/events.js';
import { loadProgress } from '../core/learning.js';
import { CITY_BY_ID } from '../data/cities.js';
import { JUNCTIONS } from '../data/hotspots.js';
import { PLACE_BY_ID } from '../data/places.js';
import { STATES } from '../data/town-names.js';
import { EX } from '../sim/examiner.js';
import { packHere, placeSpot, spotNear } from '../sim/place-spots.js';
import { roamFromStart, roamSpot, spotStillThere } from '../sim/roam.js';
import { mapBounds } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import {
  CITY_LIST,
  centresIn,
  citiesFor,
  cityWorld,
  examArea,
  placesIn,
  pointOn,
  practicePlaces,
  startIn,
  startNear,
  streetInCity,
  streetName,
  townHere,
} from './area-map.js';
import { canRequest, requestTown, wasRequested } from './city-request.js';
import { findCities, inOrder, isBlank, nearestCity, officialName, readTowns, townLabel } from './city-search.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, $$, biPair, tx } from './dom.js';
import { makeGermanyMap } from './germany-map.js';
import { refreshHome } from './home.js';
import { forgetHints } from './hotspots.js';
import { lastStop } from './last-stop.js';
import { findNames, linesOf, nameAt, streetOfSpot } from './map-names.js';
import { bindPickList, checkRow } from './pick-list.js';
import { MORE_LINES, MORE_PLACES, isRealPlace, placeName, placePic } from './places.js';
import {
  chosenCity,
  chosenMore,
  currentPlace,
  goToPlace,
  keepSeedOnce,
  rememberPlace,
  startPracticeDrive,
  townChoice,
  townPending,
} from './seedui.js';
import { makeMap } from './spot-map.js';

const FADE_MS = 200;
const SHORT = 500;
const FOOT_GAP = 8;
const CITY_M = 7000;
const VIEW_M = 2400;
const CLOSE_M = 1400;
const MOST_ROWS = 40;
const EDGE = {
  beside: { left: 48, top: 104, right: 124, bottom: 104 },
  short: { left: 16, top: 64, right: 84, bottom: 64 },
  below: { left: 16, top: 24, right: 72, bottom: 72 },
};
const PURPOSES = {
  roam: {
    ask: ['Wo möchtest du fahren?', 'Where do you want to drive?'],
    go: ['Losfahren', 'Drive'],
    inCity: ({ shortDe: de, shortEn: en }) => [`In ${de} losfahren`, `Drive in ${en}`],
    meanwhile: ({ shortDe: de, shortEn: en }) => [`Solange in ${de} fahren`, `Drive in ${en} for now`],
  },
  exam: {
    ask: ['Wo fährst du die Prüfung?', 'Where do you take the test?'],
    go: ['Probeprüfung starten', 'Start mock test'],
    inCity: ({ shortDe: de, shortEn: en }) => [`Probeprüfung in ${de} starten`, `Start mock test in ${en}`],
    choose: ({ shortDe: de, shortEn: en }) => [`Prüfstelle in ${de} wählen`, `Choose a test centre in ${en}`],
    askPlace: () => ['Wo beginnt deine Prüfung?', 'Where does your test start?'],
    meanwhile: ({ shortDe: de, shortEn: en }) => [`Solange Probeprüfung in ${de}`, `Mock test in ${en} for now`],
  },
  practice: {
    ask: ['Wo möchtest du üben?', 'Where do you want to practise?'],
    go: ['Hier üben', 'Practise here'],
    inCity: ({ shortDe: de, shortEn: en }) => [`In ${de} üben`, `Practise in ${en}`],
    choose: ({ shortDe: de, shortEn: en }) => [`Ort in ${de} wählen`, `Choose a place in ${en}`],
    askPlace: ({ shortDe: de, shortEn: en }) => [
      `Wo in ${de} möchtest du üben?`,
      `Where in ${en} do you want to practise?`,
    ],
    meanwhile: ({ shortDe: de, shortEn: en }) => [`Solange in ${de} üben`, `Practise in ${en} for now`],
  },
  city: {
    ask: ['Wähle deine Stadt', 'Choose your city'],
    go: ['Diesen Ort wählen', 'Choose this place'],
    inCity: ({ shortDe: de, shortEn: en }) => [`${de} wählen`, `Choose ${en}`],
    meanwhile: ({ shortDe: de, shortEn: en }) => [`Solange ${de} wählen`, `Choose ${en} for now`],
  },
};
const CENTRES = {
  tip: ['Im hellen Gebiet fährst du die Prüfung.', 'You take the test in the light area.'],
};
const STREETS = {
  ask: ({ shortDe: de, shortEn: en }) => [`Wo in ${de} startest du?`, `Where in ${en} do you start?`],
  choose: ['Startort selbst wählen', 'Choose where to start'],
  search: ['Straße, Stadtteil oder Ort', 'Street, district or place'],
  from: (name) => [`Ab ${name[0]} losfahren`, `Drive from ${name[1]}`],
  near: (name) => [`In der Nähe von ${name[0]} losfahren`, `Drive near ${name[1]}`],
  tip: ['Klicke auf einen Namen oder eine Straße.', 'Click a name or a street.'],
  nothing: ['Hier nichts gefunden.', 'Nothing found here.'],
};
const CITY_SEARCH = ['Stadt suchen', 'Search for a city'];
const TEXT = {
  missing: ['Noch nicht verfügbar', 'Not available yet'],
  ask: ([de, en]) => [`${de} anfragen`, `Request ${en}`],
  sends: ([de]) => [
    `Gesendet wird „${de}“ mit deiner anonymen Statistik.`,
    `Sends “${de}” with your anonymous statistics.`,
  ],
  thanks: ([de, en]) => [`Danke, wir haben ${de} notiert.`, `Thanks, we’ve noted ${en}.`],
  sooner: ['Je mehr danach fragen, desto eher bauen wir die Stadt.', 'The more people ask, the sooner we build it.'],
  nothing: ['Wir ergänzen nur Städte in Deutschland.', 'We only add cities in Germany.'],
  otherCity: ['Andere Stadt wählen', 'Choose another city'],
  goOn: ['Du startest dort, wo du zuletzt gefahren bist.', 'You start where you last drove.'],
  more: ['Weitere Orte', 'More places'],
};

const PICK = {
  purpose: 'roam',
  fromPause: false,
  step: 'city',
  direct: false,
  city: '',
  more: '',
  town: null,
  centre: '',
  query: '',
  street: null,
  name: null,
  first: null,
  roads: [],
  names: [],
  world: '',
};
let map = null;
let germany = null;
let towns = [];
let loading = null;

const cities = () => citiesFor(PICK.purpose);
const cityOf = (id) => CITY_LIST.find((city) => city.id === id);
function townNamed(key) {
  const [shortDe, shortEn] = placeName(key);
  return { shortDe, shortEn };
}
const played = () => Object.fromEntries(MORE_PLACES.filter(isRealPlace).map((key) => [placeName(key)[0], key]));
const lastCity = () => chosenCity(PICK.purpose).id;
const isBuilt = (key) => key === townChoice() && !townPending();

export function firstCentre(cityId, last) {
  const centres = centresIn(cityId);
  return centres.find(({ id }) => id === last) || centres[0];
}

export const choicesIn = (cityId, purpose) =>
  purpose === 'exam' ? centresIn(cityId) : purpose === 'practice' ? practicePlaces(cityId) : [];
const severalIn = (cityId, purpose) => choicesIn(cityId, purpose).length > 1;

const rowHtml = (key, name, line, kind = '') =>
  `<button class="pickRow" type="button" role="radio" aria-checked="false" data-start="${escHtml(key)}">` +
  (kind && `<i class="cityLamp ${kind}" aria-hidden="true"></i>`) +
  `<span class="ml"><strong>${biPair(name.map(escHtml))}</strong><small>${biPair(line)}</small></span></button>`;

const moreRow = (key) => rowHtml('more:' + key, placeName(key), MORE_LINES[key], 'off');

export const cityRow = (city) => rowHtml('city:' + city.id, [city.de, city.en], STATES[city.state], 'on');

function townRow(town) {
  const [de, en] = TEXT.missing;
  const [landDe, landEn] = STATES[town.state];
  const line = town.twice || town.name === landDe ? TEXT.missing : [`${de} · ${landDe}`, `${en} · ${landEn}`];
  return rowHtml('town:' + town.rank, townLabel(town), line, 'off');
}

export function cityListHtml(cities, lastId, open = false) {
  return (
    inOrder(cities, lastId).map(cityRow).join('') +
    `<details class="fold" id="startMore"${open ? ' open' : ''}><summary>${biPair(TEXT.more)}</summary>` +
    `${MORE_PLACES.map(moreRow).join('')}</details>`
  );
}

export function hitListHtml(hits) {
  if (!hits.length) return `<p class="none">${biPair(TEXT.nothing)}</p>`;
  return hits.map(({ city, town, more }) => (city ? cityRow(city) : more ? moreRow(more) : townRow(town))).join('');
}

const partName = (pack) => placeName(CITY_BY_ID[pack].pick).map((name) => name.split(' · ').at(-1));

function junctionLine(pack) {
  const count = JUNCTIONS[pack].length;
  return [`${count} echte Kreuzungen und viele Übungen`, `${count} real junctions and many exercises`];
}

export const choiceListHtml = (cityId, purpose) =>
  choicesIn(cityId, purpose)
    .map((place) =>
      purpose === 'exam'
        ? rowHtml('centre:' + place.id, [place.de, place.en], [place.lineDe, place.lineEn])
        : rowHtml('centre:' + place.id, partName(place.pack || ''), junctionLine(place.pack || '')),
    )
    .join('');

function showPicture(key) {
  const view = $('startPic');
  const src = placePic(key);
  if (view.dataset.pic === src) return;
  view.dataset.pic = src;
  const img = new Image();
  img.alt = '';
  img.src = src;
  img
    .decode()
    .then(() => {
      if (view.dataset.pic !== src) return;
      const old = [...view.children];
      view.append(img);
      setTimeout(() => old.forEach((el) => el.remove()), FADE_MS);
    })
    .catch(() => {});
}

function loadGermany() {
  loading ||= Promise.all([import('../data/german-towns.js'), import('../data/germany-outline.js')])
    .then(([{ GERMAN_TOWNS }, { GERMANY_OUTLINE }]) => {
      towns = readTowns(GERMAN_TOWNS);
      const known = new Set(citiesFor('roam').map(({ de }) => de));
      germany.light(
        GERMANY_OUTLINE,
        towns.filter(({ name }) => !known.has(name)),
      );
      if (PICK.step === 'city' && !isBlank(PICK.query)) search(PICK.query);
    })
    .catch(() => {
      loading = null;
    });
}

function viewNow() {
  if (PICK.step === 'centre') return 'city';
  if (PICK.step === 'street') return PICK.more ? 'town' : 'city';
  return PICK.more ? 'picture' : 'germany';
}

const nearestTo = (town) => nearestCity(town.at, cities());
const targetCity = () => (PICK.town ? nearestTo(PICK.town).id : PICK.city);
const takesRequest = () => PICK.step === 'city' && !!PICK.town && !wasRequested(PICK.town) && canRequest(PICK.town);

function openWorld() {
  const view = viewNow();
  $('start').dataset.view = view;
  if (view === 'germany' || view === 'picture') return;
  const world = PICK.more ? 'town:' + PICK.more : PICK.city;
  if (PICK.world === world + PICK.step) return;
  PICK.world = world + PICK.step;
  Object.assign(PICK, { roads: [], names: [] });
  const streetAt = PICK.step === 'street' ? spotAt : null;
  if (view === 'town') {
    const town = townHere();
    PICK.names = town.names;
    map.open({ ...town, bounds: mapBounds(MAP) }, streetAt);
    return;
  }
  const opened = PICK.world;
  const city = cityWorld(PICK.city, (part) => {
    if (PICK.world !== opened) return;
    PICK.roads = PICK.roads.concat(part.roads);
    PICK.names = PICK.names.concat(part.names);
    map.add(part);
    if (PICK.step !== 'street') return;
    findFirst();
    if (!isBlank(PICK.query) && !PICK.street) {
      search(PICK.query);
      return;
    }
    fillList();
    paint();
  });
  PICK.names = [...placesOnMap(), ...city.names];
  map.open(city, streetAt);
}

const spotAt = (x, z, options) =>
  PICK.more ? roamSpot(MAP, x, z, options) : streetInCity(PICK.city, PICK.roads, x, z, options);

const placesOnMap = () =>
  placesIn(PICK.city)
    .filter(({ start }) => !start)
    .map((place) => {
      const { x, z } = pointOn(PICK.city, place.at);
      return nameAt(place.testCentre ? 'test' : 'place', [place.de, place.en], x, z);
    });

function firstAt() {
  if (PICK.more) return { kind: 'start', spot: roamFromStart(MAP, START) };
  const stop = startsWhereStopped(PICK);
  if (!stop) {
    const { x, z } = pointOn(PICK.city, startIn(PICK.city).at);
    return { kind: 'start', spot: spotAt(x, z) };
  }
  const [x, z, degrees] = stop.at;
  const road = PICK.roads.find(({ pack }) => pack === stop.pack);
  if (!road && (MAP.world || stop.pack !== packHere())) return null;
  const shift = road?.shift || { x: 0, z: 0 };
  return { kind: 'last', spot: spotAt(x + shift.x, z + shift.z, { heading: headingOf(degrees) }) };
}

function findFirst() {
  const found = firstAt();
  if (!found?.spot) return;
  const { kind, spot } = found;
  const name = streetName(spot);
  PICK.first = { ...(name && nameAt(kind, [name, name], spot.x, spot.z)), spot };
}

function streetNote({ de, en, oneway, turnable, edgeId }) {
  if (turnable || !edgeId) return [de, en];
  return oneway
    ? [de + '. Einbahnstraße, nur diese Richtung.', en + '. One-way street, this direction only.']
    : [de + '. Andersherum geht es nicht weiter.', en + '. The road does not go on the other way.'];
}

function footText() {
  if (PICK.step === 'centre') return PICK.purpose === 'exam' ? CENTRES.tip : null;
  if (PICK.step === 'street') return PICK.street ? streetNote(PICK.street) : STREETS.tip;
  return null;
}

const spotShown = () => (PICK.step === 'street' ? PICK.street || PICK.first?.spot || null : null);

function showFoot() {
  const text = footText();
  const words = text ? biPair(text.map(escHtml)) : '';
  $('startTip').innerHTML = PICK.street ? `<strong>${words}</strong>` : words;
  $('bStartTurn').hidden = !spotShown()?.turnable;
}

function pinsNow() {
  if (PICK.step === 'centre')
    return choicesIn(PICK.city, PICK.purpose).map((place) => ({
      ...pointOn(PICK.city, place.at),
      id: place.id,
      name: PICK.purpose === 'exam' ? [place.de, place.en] : partName(place.pack || ''),
      chosen: place.id === PICK.centre,
    }));
  if (PICK.step !== 'street') return [];
  const one = chosenName();
  const spot = spotShown();
  return one && spot ? [{ ...one, ...(PICK.name ? {} : { x: spot.x, z: spot.z }), chosen: true }] : [];
}

const chosenName = () => {
  if (!PICK.street) return PICK.first?.id ? PICK.first : null;
  if (PICK.name) return PICK.name;
  const { x, z } = PICK.street;
  const name = streetName(PICK.street);
  return name ? streetOfSpot(map.streets(), name, x, z) || nameAt('street', [name, name], x, z) : null;
};

function titleNow() {
  if (PICK.step === 'centre') return PURPOSES[PICK.purpose].askPlace(cityOf(PICK.city));
  if (PICK.step === 'asked') return TEXT.thanks(townLabel(PICK.town));
  if (PICK.step === 'street') return STREETS.ask(PICK.more ? townNamed(PICK.more) : cityOf(PICK.city));
  return PURPOSES[PICK.purpose].ask;
}

export function startsWhereStopped({ purpose, fromPause, city }) {
  return purpose === 'roam' && !fromPause && city ? lastStop(city) : null;
}

export function goText({ step, purpose, city, more, town } = PICK) {
  const { go, inCity, meanwhile, choose } = PURPOSES[purpose];
  if (town) return takesRequest() ? TEXT.ask(townLabel(town)) : meanwhile(nearestTo(town));
  const from = step === 'street' && chosenName();
  if (from) return (PICK.name?.kind === 'street' ? STREETS.near : STREETS.from)(from.name);
  if (step !== 'city' || more) return go;
  return severalIn(city, purpose) ? choose(cityOf(city)) : inCity(cityOf(city));
}

function noteText() {
  const { step, town, more } = PICK;
  if (step === 'asked') return TEXT.sooner;
  if (takesRequest()) return TEXT.sends([officialName(town)]);
  if (town && wasRequested(town)) return TEXT.thanks(townLabel(town));
  if (step !== 'city' || more || town) return null;
  return startsWhereStopped(PICK) ? TEXT.goOn : null;
}

export function asideText({ step, purpose, more, town } = PICK) {
  if (step === 'centre' || step === 'asked') return TEXT.otherCity;
  if (takesRequest()) return PURPOSES[purpose].meanwhile(nearestTo(town));
  if (step !== 'city' || purpose !== 'roam' || town || (more && !isBuilt(more))) return null;
  return STREETS.choose;
}

const startsExam = () =>
  PICK.purpose === 'exam' &&
  PICK.step !== 'asked' &&
  !takesRequest() &&
  (PICK.step === 'centre' || !!PICK.more || centresIn(targetCity()).length < 2);

function say(id, text) {
  $(id).hidden = !text;
  $(id).innerHTML = text ? biPair(text) : '';
}

const chosenKey = () => {
  if (PICK.step === 'centre') return 'centre:' + PICK.centre;
  if (PICK.step === 'street') return 'name:' + chosenName()?.id;
  if (PICK.town) return 'town:' + PICK.town.rank;
  return PICK.more ? 'more:' + PICK.more : 'city:' + PICK.city;
};

function paint() {
  const { step, more, city, town } = PICK;
  say('startT', titleNow().map(escHtml));
  say('startNote', noteText()?.map(escHtml));
  say('bStartAside', asideText()?.map(escHtml));
  $('bStartGo').innerHTML = biPair(goText().map(escHtml));
  $('startSearch').hidden = step !== 'city' && step !== 'street';
  $('startList').hidden = step === 'asked';
  $('startHintsRow').hidden = !startsExam();
  const fold = $('startMore');
  if (fold instanceof HTMLDetailsElement && more && step === 'city') fold.open = true;
  checkRow(
    $('startList'),
    $$('#startList .pickRow').find((row) => row.dataset.start === chosenKey()),
  );
  openWorld();
  showFoot();
  const view = viewNow();
  if (view === 'germany')
    germany.show({ city: town ? '' : city, town, asked: step === 'asked', nearest: town ? targetCity() : '' });
  else if (view === 'picture') showPicture(more);
  else {
    const centre = step === 'centre' && PLACE_BY_ID[PICK.centre];
    map.show({
      pins: pinsNow(),
      spot: spotShown(),
      fast: true,
      area: centre && PICK.purpose === 'exam' ? examArea(centre) : null,
      names: step === 'street' ? PICK.names : [],
    });
  }
}

function fillList() {
  const list = $('startList');
  if (PICK.step === 'centre') list.innerHTML = choiceListHtml(PICK.city, PICK.purpose);
  else if (PICK.step === 'street') list.innerHTML = nameListHtml();
  else if (isBlank(PICK.query)) list.innerHTML = cityListHtml(cities(), lastCity(), !!PICK.more);
  else list.innerHTML = hitListHtml(hitsFor(PICK.query));
  list.scrollTop = 0;
}

const hitsFor = (query) => findCities(query, { cities: cities(), towns, played: played() }).slice(0, MOST_ROWS);

const nameRow = (one) => rowHtml('name:' + one.id, one.name, linesOf(one, PICK.names).map(escHtml));

function namesListed() {
  if (!isBlank(PICK.query)) return findNames(PICK.query, [...PICK.names, ...map.streets()]).slice(0, MOST_ROWS);
  const places = PICK.names.filter(({ rank, kind }) => rank === 1 && kind !== 'district');
  const districts = PICK.names.filter(({ kind }) => kind === 'district');
  return [PICK.first, ...places, ...districts].filter((one) => one?.id).slice(0, MOST_ROWS);
}

function nameListHtml() {
  const listed = namesListed();
  const chosen = isBlank(PICK.query) && chosenName();
  const missing = chosen && !listed.some(({ id }) => id === chosen.id);
  if (!listed.length && !missing) return `<p class="none">${biPair(STREETS.nothing)}</p>`;
  return (missing ? [chosen, ...listed] : listed).map(nameRow).join('');
}

function chooseName(id, calm = true) {
  const one = [PICK.first, ...PICK.names, ...map.streets()].find((other) => other?.id === id);
  if (!one) return;
  if (one === PICK.first) Object.assign(PICK, { street: null, name: null });
  else {
    const { spot, isThere } = startNear(one, spotAt);
    if (!spot) return;
    Object.assign(PICK, { street: withPack(spot), name: one.kind === 'street' && isThere ? null : one });
  }
  paint();
  if (calm) map.around({ x: one.x, z: one.z, span: one.kind === 'street' ? CLOSE_M : VIEW_M, calm });
}

function choose(key) {
  const [kind] = key.split(':', 1);
  const id = key.slice(kind.length + 1);
  if (kind === 'name') {
    chooseName(id);
    return;
  }
  if (kind === 'centre') PICK.centre = id;
  else
    Object.assign(PICK, {
      town: kind === 'town' ? towns[Number(id)] : null,
      more: kind === 'more' ? id : '',
      city: kind === 'city' ? id : PICK.city,
      street: null,
    });
  paint();
  if (kind === 'centre') lookAtCentre(true);
}

function lookAtCentre(calm) {
  const place = PLACE_BY_ID[PICK.centre];
  if (PICK.purpose === 'practice') {
    map.around({ ...pointOn(PICK.city, place.at), span: CITY_M, calm });
    return;
  }
  const corners = examArea(place);
  const [xs, zs] = [corners.map(({ x }) => x), corners.map(({ z }) => z)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  map.around({ x: (left + right) / 2, z: (top + bottom) / 2, span: Math.max(right - left, bottom - top) * 1.15, calm });
}

function search(query) {
  PICK.query = query;
  fillList();
  if (PICK.step === 'street') {
    const [first] = isBlank(query) ? [] : namesListed();
    if (first) chooseName(first.id);
    else paint();
    return;
  }
  if (isBlank(query)) {
    choose('city:' + lastCity());
    return;
  }
  const [first] = hitsFor(query);
  if (!first) choose('city:' + lastCity());
  else if (first.city) choose('city:' + first.city.id);
  else choose(first.more ? 'more:' + first.more : 'town:' + first.town.rank);
}

function labelSearch(text) {
  const field = $('startQ');
  if (!(field instanceof HTMLInputElement)) return;
  field.placeholder = tx(text[0], text[1]);
  field.setAttribute('aria-label', field.placeholder);
}

function writeQuery(text) {
  const field = $('startQ');
  if (field instanceof HTMLInputElement) field.value = text;
  PICK.query = text;
}

function setQuery(text) {
  writeQuery(text);
  search(text);
}

function clearSearch() {
  writeQuery('');
  Object.assign(PICK, { town: null, more: '', city: lastCity() });
}

function chooseOnMap(cityId) {
  if (PICK.query) setQuery('');
  choose('city:' + cityId);
}

function chooseTown(town) {
  setQuery(town.name);
  choose(played()[town.name] ? 'more:' + played()[town.name] : 'town:' + town.rank);
}

const withPack = (spot) => (spot.edgeId && !PICK.more ? { ...spot, pack: packHere() } : spot);

function chooseStreet(spot) {
  const turned = PICK.street?.edgeId && PICK.street.edgeId === spot.edgeId;
  Object.assign(PICK, { street: withPack(spot), name: turned ? PICK.name : null });
  if (isBlank(PICK.query)) fillList();
  paint();
}

function lastStreet() {
  const { freeSpot } = SIM;
  const known = PICK.fromPause && freeSpot?.roam && !townPending() && lastCity() === PICK.city;
  return known && spotStillThere(MAP, freeSpot) ? { ...freeSpot, pack: packHere() } : null;
}

function firstChoice() {
  if (PICK.purpose === 'exam') return firstCentre(PICK.city, SIM.opt.place);
  const places = practicePlaces(PICK.city);
  return places.find(({ pack }) => pack === currentPlace()?.pack) || places[0];
}

function toStep(step) {
  if (PICK.step === 'asked') clearSearch();
  else writeQuery('');
  Object.assign(PICK, { step, street: null, name: null, first: null });
  labelSearch(step === 'street' ? STREETS.search : CITY_SEARCH);
  if (step === 'street') {
    openWorld();
    findFirst();
  }
  fillList();
  if (step === 'centre') PICK.centre = firstChoice().id;
  paint();
  if (step === 'centre') lookAtCentre(false);
  if (step === 'street') {
    const spot = PICK.more ? null : lastStreet();
    if (!PICK.more) map.around({ ...(spot || pointOn(PICK.city, startIn(PICK.city).at)), span: CITY_M });
    if (spot) chooseStreet(spot);
  }
  focusChosen();
}

function focusChosen() {
  const chosen = PICK.step === 'street' ? $('bStartGo') : $('startList').querySelector('[aria-checked="true"]');
  if (chosen instanceof HTMLElement) chosen.focus({ preventScroll: true });
}

function covered() {
  const main = $('startMain');
  const beside = getComputedStyle($('startView')).position === 'absolute';
  const edge = !beside ? EDGE.below : window.innerHeight > SHORT ? EDGE.beside : EDGE.short;
  const bottom = Math.max(edge.bottom, $('startView').offsetHeight - $('startFoot').offsetTop + FOOT_GAP);
  return { ...edge, bottom, left: beside ? main.offsetLeft + main.offsetWidth + edge.left : edge.left };
}

export function openStart(purpose = 'roam') {
  const fromPause = SIM.state === 'pause';
  PICK.purpose = purpose;
  const more = chosenMore();
  const city = lastCity();
  Object.assign(PICK, { fromPause, more, city, town: null, query: '', street: null, world: '' });
  const hints = $('startHints');
  if (hints instanceof HTMLInputElement) hints.checked = loadProgress().hintsFirst;
  openDialog($('start'));
  for (const id of ['menu', 'pause', 'settings', 'help', 'freeSpot']) $(id).hidden = true;
  germany.open(cities());
  loadGermany();
  PICK.direct = purpose === 'exam' && !more && !!SIM.opt.place && centresIn(city).length > 1;
  toStep(PICK.direct ? 'centre' : 'city');
  uiSfx('whoosh');
}

function stepBack() {
  if (PICK.query && document.activeElement === $('startQ')) {
    setQuery('');
    return true;
  }
  if (PICK.step === 'street' || PICK.step === 'asked' || (PICK.step === 'centre' && !PICK.direct)) {
    toStep('city');
    return true;
  }
  return false;
}

export function closeStart() {
  if (stepBack()) return false;
  $('start').hidden = true;
  if (PICK.purpose === 'practice') {
    APP.openPractice();
    return false;
  }
  $(PICK.fromPause && SIM.state === 'pause' ? 'pause' : 'menu').hidden = false;
  return true;
}

export function driveFrom({ place = null, at = null, spot = null }) {
  const start = spot || (at ? spotNear(at.x, at.z, at.h) : place ? placeSpot(place) : roamFromStart(MAP, START));
  const drivesFree = SIM.state === 'pause' && EX.phase !== 'done' && SIM.mode === 'free';
  SIM.freeSpot = start && { ...start, place: place?.id || '' };
  if (drivesFree && start) {
    forgetHints();
    APP.jumpSpot(SIM.freeSpot);
    return;
  }
  keepSeedOnce();
  startPracticeDrive('free');
}

function startExam() {
  const hints = $('startHints');
  SIM.freeSpot = null;
  if (hints instanceof HTMLInputElement && hints.checked) {
    startPracticeDrive('train');
    return;
  }
  busEmit('modeSelected', 'exam');
  APP.startDrive('exam');
}

export function startWithHints() {
  rememberPlace(chosenMore() || firstCentre(chosenCity('exam').id, SIM.opt.place).id);
  SIM.freeSpot = null;
  keepSeedOnce();
  startPracticeDrive('train');
}

export const headingOf = (degrees) => (degrees == null ? null : (degrees * Math.PI) / 180);

function startRoam() {
  const { street, more, city } = PICK;
  const stop = street || more ? null : startsWhereStopped(PICK);
  const place = more ? null : startIn(city);
  rememberPlace(more || place.id, street || stop);
  const own = street || stop ? null : place;
  if (goToPlace('roam', { place: own?.id, at: (street || stop)?.at })) return;
  const from = street?.at ? street : stop;
  const [x, z, degrees] = from?.pack === packHere() ? from.at : [];
  driveFrom({
    place: own,
    spot: street?.edgeId ? street : null,
    at: x == null ? null : { x, z, h: headingOf(degrees) },
  });
}

function rememberCity({ more, city }) {
  const here = currentPlace();
  const chosen = PICK.step === 'centre' ? PLACE_BY_ID[PICK.centre] : null;
  const stays = chosen ? here?.pack === chosen.pack : here?.city === city;
  rememberPlace(more || (stays ? here : chosen || startIn(city)).id);
}

function startPractice() {
  rememberCity(PICK);
  if (!goToPlace('practice')) APP.openPractice();
}

function takeCity() {
  rememberCity(PICK);
  if (goToPlace('')) return;
  refreshHome();
  $('menu').hidden = false;
  closeDialog($('start'));
}

function askForTown() {
  uiSfx('confirm');
  if (!requestTown(PICK.town)) {
    paint();
    return;
  }
  PICK.step = 'asked';
  paint();
  $('startT').focus({ preventScroll: true });
}

function launch() {
  uiSfx('confirm');
  if (PICK.town) Object.assign(PICK, { city: targetCity(), town: null });
  const { purpose, step, more, city } = PICK;
  if (step === 'city' && !more && severalIn(city, purpose)) toStep('centre');
  else if (purpose === 'practice') startPractice();
  else if (purpose === 'city') takeCity();
  else if (purpose === 'roam') startRoam();
  else {
    rememberPlace(more || (step === 'centre' ? PICK.centre : centresIn(city)[0].id));
    startExam();
  }
}

function bindSearch() {
  const field = $('startQ');
  field.addEventListener('input', () => field instanceof HTMLInputElement && search(field.value));
  field.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      focusChosen();
    } else if (ev.key === 'Enter' && !ev.repeat) {
      ev.preventDefault();
      if (PICK.town) $('bStartGo').focus({ preventScroll: true });
      else if ($('startList').querySelector('[aria-checked="true"]')) launch();
    }
  });
}

export function bindStart() {
  map = makeMap({
    canvas: $('startMap'),
    zoomIn: $('bStartIn'),
    zoomOut: $('bStartOut'),
    turn: $('bStartTurn'),
    covered,
    coveredBy: [$('startMain'), $('startFoot')],
    onStreet: chooseStreet,
    onPin: (id) => (PICK.step === 'centre' ? choose('centre:' + id) : chooseName(id, false)),
  });
  germany = makeGermanyMap({ box: $('startGermany'), onCity: chooseOnMap, onTown: chooseTown });
  bindPickList($('startList'), {
    choose: (row) => choose(row.dataset.start),
    confirm: () => (PICK.town ? $('bStartGo').focus({ preventScroll: true }) : launch()),
  });
  bindSearch();
  $('bStartGo').addEventListener('click', () => (takesRequest() ? askForTown() : launch()));
  $('bStartAside').addEventListener('click', () => {
    if (takesRequest()) {
      launch();
      return;
    }
    uiSfx('select');
    PICK.direct = false;
    toStep(PICK.step === 'city' ? 'street' : 'city');
  });
}
