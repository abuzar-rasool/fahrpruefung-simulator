import { MAP, TOWN_STYLES, realTown, townStyle } from '../core/map.js';
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { APP } from './actions.js';
import { $, bi, tx } from './dom.js';
import { MODES, practiceModeOf } from './modes.js';
import {
  ALL_PLACES,
  CITY_PICK,
  PLACE_LINES,
  cityPickForTown,
  cityPickOf,
  isRealPlace,
  placeName,
  placePic,
  placeShort,
  placeTitle,
} from './places.js';
import { saveOpt } from './settings.js';

export { CITY_PICK };
export const TOWN_LINES = PLACE_LINES;
export const MENU_TOWNS = ALL_PLACES;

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
  if (isRealPlace(SIM.opt.town)) return SIM.opt.town;
  return SIM.opt.townStyle in TOWN_STYLES ? SIM.opt.townStyle : 'auto';
};
const seedUrl = (seed, go, lessonId = '') => {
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
    where +
    (go ? '&go=' + go : '') +
    (lessonId ? '&lesson=' + lessonId : '') +
    (/[?&]nointro/.test(location.search) ? '&nointro' : '')
  );
};
export const routeLink = () => location.origin + seedUrl(MAP.seed, 'exam');
let seedDrives = 0;
let townWanted = false;
let keepOnce = false;

export function keepSeedOnce() {
  keepOnce = true;
}

export function townNeedsBuild({ pick, builtTown, builtStyle, wantNew }) {
  if (isRealPlace(pick) || cityPickOf(pick)) return builtTown !== pick;
  if (builtTown) return true;
  return pick === 'auto' ? wantNew : pick !== builtStyle;
}
export function townPending() {
  const here = realTown();
  const cityPick = here ? cityPickForTown(here.id, MAP.city) : null;
  return townNeedsBuild({
    pick: townChoice(),
    builtTown: cityPick || (here ? here.id : null),
    builtStyle: MAP.style,
    wantNew: townWanted,
  });
}

function openTown(seed, go, lessonId = '') {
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
    location.href = seedUrl(seed, go, lessonId);
  }, 350);
}

export function newTownGate(mode, lessonId = '') {
  const hold = keepOnce || seedKeep() || Boolean(lessonId);
  keepOnce = false;
  const another = seedDrives > 0 && !hold;
  if (!navigator.webdriver && (another || townPending())) {
    openTown(hold && !another ? MAP.seed : newSeed(), mode, lessonId);
    return false;
  }
  seedDrives++;
  return true;
}

export function routeMeta() {
  const info = MAP.info.route || {};
  const town = realTown();
  const place = town ? placeShort(cityPickForTown(town.id, MAP.city) || town.id) : placeName(MAP.style || townChoice());
  return { place, seed: MAP.seed, km: info.km || '?' };
}

export const placeHasExam = (key = townChoice()) => cityPickOf(key)?.mockTest !== false;

export function townRefresh() {
  const c = townChoice();
  const here = realTown();
  const cityPick = here ? cityPickForTown(here.id, MAP.city) : null;
  const shown = c === 'auto' ? cityPick || (here ? here.id : MAP.style) : c;
  const name = c === 'auto' ? placeName('auto') : placeShort(shown);
  $('townName').innerHTML = bi(name[0], name[1]);
  $('bTown').setAttribute('aria-label', tx('Ort ändern, aktuell ' + name[0], 'Change place, currently ' + name[1]));
  if ($('menuOsm')) $('menuOsm').hidden = !here;
}

function townPick(key) {
  const before = townChoice();
  const city = cityPickOf(key);
  SIM.opt.city = !!city;
  if (city) SIM.opt.town = city.id;
  else if (isRealPlace(key)) SIM.opt.town = key;
  else {
    SIM.opt.town = 'auto';
    SIM.opt.townStyle = key;
    if (key === 'auto') townWanted = true;
  }
  saveOpt();
  if (key !== before) busEmit('townChanged', key);
  townRefresh();
}

const newSeed = () => 1 + Math.floor(Math.random() * 99998);

export function goToTown(key) {
  townPick(key);
  if (navigator.webdriver || !townPending()) return false;
  openTown(newSeed(), '');
  return true;
}

export function startPracticeDrive(mode) {
  const chosen = practiceModeOf(mode);
  SIM.opt.practiceMode = chosen;
  saveOpt();
  busEmit('modeSelected', chosen);
  APP.startDrive(chosen);
}

function clearLaunchParams() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('go') && !url.searchParams.has('lesson')) return;
    url.searchParams.delete('go');
    url.searchParams.delete('lesson');
    history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));
  } catch (e) {}
}

export function seedUiInit() {
  if (/[?&](town|seed)=/.test(location.search)) {
    const here = realTown();
    SIM.opt.town = here ? here.id : 'auto';
    SIM.opt.city = !!here && MAP.city;
    saveOpt();
  }
  townRefresh();
  busEmit('townChanged', townChoice());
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
      clearLaunchParams();
      if (['picker', 'practice'].includes(go) && !navigator.webdriver && APP.openFreePicker)
        APP.openFreePicker({ practise: go === 'practice' });
      else APP.startDrive(go in MODES ? go : 'exam');
    }, 300);
}
