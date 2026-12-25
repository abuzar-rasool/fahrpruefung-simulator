import { MAP, TOWN_STYLES, realTown, townStyle } from '../core/map.js';
import { isOnMap, mapOf, worldOf } from '../core/place-maps.js';
import { lastTest, loadProgress, rememberTest, saveProgress } from '../core/learning.js';
import { SIM } from '../core/state.js';
import { otherSeed } from '../core/world-format.js';
import { busEmit } from '../core/events.js';
import { APP } from './actions.js';
import { CITY_LIST, citiesFor } from './area-map.js';
import { nearestCity } from './city-search.js';
import { $, tx } from './dom.js';
import { MODES, practiceModeOf } from './modes.js';
import { WORLD_BY_ID } from '../data/cities.js';
import { PLACE_BY_ID } from '../data/places.js';
import {
  MORE_PLACES,
  cityPickForTown,
  cityPickOf,
  isRealPlace,
  packPlaces,
  placeName,
  placePic,
  placeShort,
  placeTitle,
  worldPlace,
} from './places.js';
import { saveOpt } from './settings.js';

const seedQ = (k) => (location.search.match(new RegExp('[?&]' + k + '=([a-zA-Z0-9_-]+)')) || [])[1];
const seedKeep = () => {
  try {
    return localStorage.getItem('fahrsimKeepSeed') === '1';
  } catch (e) {
    return false;
  }
};
export const townChoice = () => {
  const cityPick = cityPickForTown(SIM.opt.town, SIM.opt.city);
  if (cityPick) return cityPick;
  if (isRealPlace(SIM.opt.town) || (SIM.opt.city && WORLD_BY_ID[SIM.opt.town])) return SIM.opt.town;
  return SIM.opt.townStyle in TOWN_STYLES ? SIM.opt.townStyle : 'auto';
};
const townOf = (place) => place.pack || worldOf(place);
export function currentPlace() {
  const { city, town, place } = SIM.opt;
  if (!city) return null;
  const last = PLACE_BY_ID[place];
  return last && mapOf(last) && townOf(last) === town ? last : packPlaces(town)[0] || null;
}
export const chosenMore = () => MORE_PLACES.find((key) => key === townChoice()) || '';
export function chosenCity(purpose) {
  const { city } = currentPlace() || PLACE_BY_ID[SIM.opt.place] || Object.values(PLACE_BY_ID)[0];
  const open = citiesFor(purpose);
  return open.find(({ id }) => id === city) || nearestCity(CITY_LIST.find(({ id }) => id === city).at, open);
}
export function chosenName() {
  if (chosenMore()) return placeName(chosenMore());
  const { shortDe, shortEn } = chosenCity('city');
  return [shortDe, shortEn];
}
export function wantedWorld() {
  const place = currentPlace();
  return place ? worldOf(place) : '';
}
const practisesOnSmallMap = () => !!currentPlace()?.pack;
let picked = false;
export const pickedPlace = () => (picked ? currentPlace()?.id : null) || null;
const seedUrl = (seed, go, { lesson = '', at = null, place: from = '', world: open = null } = {}) => {
  const world = open ?? (go === 'practice' && practisesOnSmallMap() ? '' : wantedWorld());
  const place = from || (world && !open ? currentPlace().id : '');
  const c = townChoice();
  const city = cityPickOf(c);
  const where = city
    ? '&town=' + city.id + '&city=1' + (city.profile === 'exam' ? '&route=exam' : '')
    : isRealPlace(c)
      ? '&town=' + c
      : '';
  return (
    location.pathname +
    '?seed=' +
    seed +
    (world ? '&world=' + world : where) +
    (go ? '&go=' + go : '') +
    (lesson ? '&lesson=' + lesson : '') +
    (place ? '&place=' + place : '') +
    (at ? '&at=' + at.join('_') : '') +
    ['nointro', 'worlds']
      .map((key) => (new RegExp('[?&]' + key + '\\b').test(location.search) ? '&' + key : ''))
      .join('')
  );
};
const worldStart = () =>
  MAP.world ? { world: seedQ('world') || MAP.world.id, place: MAP.world.graph.from || '' } : { world: '' };
export const routeLink = () => location.origin + seedUrl(MAP.seed, 'exam', worldStart());
let seedDrives = 0;
let townWanted = false;
let keepOnce = false;
let testedSeed = null;

export function keepSeedOnce() {
  keepOnce = true;
}

export function keepFreshSeed() {
  if (!MAP.world && testedSeed !== MAP.seed) keepSeedOnce();
}

export function townNeedsBuild({ pick, builtTown, builtStyle, wantNew }) {
  if (isRealPlace(pick) || cityPickOf(pick)) return builtTown !== pick;
  if (builtTown) return true;
  return pick === 'auto' ? wantNew : pick !== builtStyle;
}
export function townPending() {
  const world = wantedWorld();
  if (!picked && (MAP.world || world)) return false;
  if (MAP.world || world) return MAP.world?.id !== world;
  const here = realTown();
  const cityPick = here ? cityPickForTown(here.id, MAP.city) : null;
  return townNeedsBuild({
    pick: townChoice(),
    builtTown: cityPick || (here ? here.id : null),
    builtStyle: MAP.style,
    wantNew: townWanted,
  });
}

function openTown(seed, go, more = {}) {
  const html = document.documentElement;
  const choice = townChoice();
  const place = choice === 'auto' ? townStyle(seed, choice) : choice;
  const name = placeTitle(place);
  html.classList.toggle('boot-quick', !!go);
  html.classList.add('booting', 'boot-pic');
  html.classList.remove('boot-ready');
  html.style.setProperty('--place-pic', `url("${new URL(placePic(place), location.href)}")`);
  $('bootName').textContent = tx(name[0], name[1]);
  $('bootFill').style.transform = 'scaleX(0)';
  const boot = $('boot');
  boot.classList.remove('out');
  boot.hidden = false;
  setTimeout(() => {
    location.href = seedUrl(seed, go, more);
  }, 350);
}

export function newTownGate(mode, lessonId = '') {
  const hold = keepOnce || seedKeep() || Boolean(lessonId);
  keepOnce = false;
  const another = seedDrives > 0 && !hold;
  if (MAP.world && !townPending()) {
    if (mode === 'free') return true;
    const { manifest } = MAP.world;
    const start = worldStart();
    if (manifest.tests[pickedPlace()]) start.place = pickedPlace();
    const centre = start.place || Object.keys(manifest.tests)[0];
    const last = lastTest(loadProgress(), centre);
    if (!navigator.webdriver && another) {
      location.href = seedUrl(otherSeed(manifest, centre, last || MAP.seed, newSeed()), mode, start);
      return false;
    }
    if (!navigator.webdriver && !hold && last) MAP.seed = MAP.builtSeed = otherSeed(manifest, centre, last, MAP.seed);
    if (!lessonId) saveProgress(rememberTest(loadProgress(), centre, MAP.seed));
    seedDrives++;
    return true;
  }
  if (!navigator.webdriver && (another || townPending())) {
    openTown(hold && !another ? MAP.seed : seedAfterLast(), mode, { lesson: lessonId });
    return false;
  }
  seedDrives++;
  if (mode === 'exam') testedSeed = MAP.seed;
  return true;
}

export function routeMeta() {
  const info = MAP.info.route || {};
  const town = realTown();
  const place = MAP.world
    ? worldPlace(MAP.world.graph)
    : town
      ? placeShort(cityPickForTown(town.id, MAP.city) || town.id)
      : placeName(MAP.style || townChoice());
  return { place, seed: MAP.seed, km: info.km || '?' };
}

export const placeHasExam = (key = townChoice()) =>
  MAP.world && key === townChoice() ? MAP.info.testAvailable : cityPickOf(key)?.mockTest !== false;

export function rememberPlace(key, start = null) {
  const before = townChoice();
  const place = PLACE_BY_ID[key];
  const world = place && worldOf(place);
  const pack = world ? townOf(place) : start?.pack || place?.pack;
  picked = true;
  SIM.opt.city = !!pack;
  if (pack) {
    SIM.opt.town = pack;
    SIM.opt.place = world || place?.pack === pack ? key : packPlaces(pack)[0]?.id || '';
  } else if (isRealPlace(key)) SIM.opt.town = key;
  else {
    SIM.opt.town = 'auto';
    SIM.opt.townStyle = key;
    if (key === 'auto') townWanted ||= before !== 'auto';
  }
  saveOpt();
}

const newSeed = () => 1 + Math.floor(Math.random() * 99998);
function seedAfterLast() {
  const last = lastTest(loadProgress(), currentPlace()?.id);
  return last ? last + 1 : newSeed();
}

function practiceElsewhere() {
  if (!wantedWorld()) return townPending();
  if (practisesOnSmallMap()) return !!MAP.world || !MAP.city || MAP.town !== currentPlace().pack;
  return townPending() || (picked && currentPlace().id !== MAP.world.graph.from);
}

export function startsElsewhere(go) {
  if (go === 'practice') return practiceElsewhere();
  const otherCity = !go && !!MAP.world && picked && currentPlace()?.city !== MAP.world.graph.city;
  return townPending() || otherCity;
}

export function goToPlace(go, more = {}) {
  if (navigator.webdriver || !startsElsewhere(go)) return false;
  openTown(newSeed(), go, more);
  return true;
}

export function startPracticeDrive(mode) {
  const chosen = practiceModeOf(mode);
  SIM.opt.practiceMode = chosen;
  saveOpt();
  busEmit('modeSelected', chosen);
  APP.startDrive(chosen);
}

const LAUNCH = ['go', 'lesson', 'place', 'at'];
const OLD_PICKER = 'picker';

export function launchStart(search, pack) {
  const query = new URLSearchParams(search);
  const place = PLACE_BY_ID[query.get('place')];
  const at = /^(-?\d{1,6})_(-?\d{1,6})(?:_(-?\d{1,3}))?$/.exec(query.get('at') || '');
  return {
    place: place && isOnMap(place, pack) ? place : null,
    at: at ? { x: Number(at[1]), z: Number(at[2]), h: at[3] ? (Number(at[3]) * Math.PI) / 180 : null } : null,
  };
}

function clearLaunchParams() {
  try {
    const url = new URL(location.href);
    if (!LAUNCH.some((name) => url.searchParams.has(name))) return;
    for (const name of LAUNCH) url.searchParams.delete(name);
    history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));
  } catch (e) {}
}

export function seedUiInit() {
  if (!MAP.world && /[?&](town|seed)=/.test(location.search)) {
    const here = realTown();
    SIM.opt.town = here ? here.id : 'auto';
    SIM.opt.city = !!here && MAP.city;
    const { place } = launchStart(location.search, SIM.opt.city ? here.id : '');
    if (place) SIM.opt.place = place.id;
    saveOpt();
  }
  if (MAP.world) {
    const { place } = launchStart(location.search, MAP.world.id);
    if (place) rememberPlace(place.id);
  }
  const lessonId = seedQ('lesson');
  const go = seedQ('go');
  if (lessonId && APP.startLesson)
    setTimeout(() => {
      seedDrives = 0;
      clearLaunchParams();
      APP.startLesson(lessonId);
    }, 300);
  else if (go)
    setTimeout(() => {
      seedDrives = 0;
      const start = launchStart(location.search, MAP.city ? MAP.town : '');
      clearLaunchParams();
      if (go === OLD_PICKER) APP.openStart('roam');
      else if (go === 'practice') APP.openPractice();
      else if (go === 'roam') APP.driveFrom(start);
      else {
        keepSeedOnce();
        APP.startDrive(go === 'free' || !placeHasExam() ? 'free' : go in MODES ? go : 'exam');
      }
    }, 300);
}
