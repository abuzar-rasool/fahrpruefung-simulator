import { MAP, TOWN_STYLES, realTown } from '../core/map.js';
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { APP } from './actions.js';
import { $, $$, bi, tx } from './dom.js';
import { MODES, practiceModeOf } from './modes.js';
import {
  ALL_PLACES,
  CITY_PICK,
  PLACE_BADGES,
  PLACE_GROUPS,
  PLACE_LINES,
  cityAreasOf,
  cityGroupForPick,
  cityPickForTown,
  cityPickOf,
  isRealPlace,
  placeName,
  placePic,
  placeShort,
} from './places.js';
import { saveOpt } from './settings.js';

export { CITY_PICK };
export const TOWN_LINES = PLACE_LINES;
export const MENU_TOWNS = ALL_PLACES;

const OSM_LINK = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const MLY_LINK = '<a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a>';
const OSM = bi(
  'Kartendaten © ' +
    OSM_LINK +
    '-Mitwirkende, ODbL · 3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet · Verkehrszeichen: ' +
    MLY_LINK +
    ', CC BY-SA 4.0',
  'Map data © ' +
    OSM_LINK +
    ' contributors, ODbL · 3D building models LoD2: HVBG Hessen, dl-de/zero-2.0, modified · Traffic signs: ' +
    MLY_LINK +
    ', CC BY-SA 4.0',
);
const SHUFFLE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 3.8c1.1 1.6 2.3 2.6 4.3 2.6H21M3 17h3.5c2 0 3.2-1 4.3-2.6M17.5 4 21 7l-3.5 3M17.5 14l3.5 3-3.5 3M13.2 9.6C14.3 8 15.5 7 17.5 7H21"/></svg>';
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
let seedDrives = 0;
let townWanted = false;
let keepOnce = false;
let onPicked = null;

export function setTownPickedHook(fn) {
  onPicked = fn;
}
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

function driveLoading(kicker) {
  const html = document.documentElement;
  html.classList.add('boot-quick', 'booting');
  html.classList.remove('boot-ready');
  $('bootKick').textContent = kicker;
  $('bootFill').style.transform = 'scaleX(0)';
  $('bootPct').textContent = '';
  const boot = $('boot');
  boot.classList.remove('out');
  boot.hidden = false;
}

export function newTownGate(mode, lessonId = '') {
  const hold = keepOnce || seedKeep() || Boolean(lessonId);
  keepOnce = false;
  const another = seedDrives > 0 && !hold;
  if (!navigator.webdriver && (another || townPending())) {
    const c = townChoice();
    const seed = hold && !another ? MAP.seed : 1 + Math.floor(Math.random() * 99998);
    const name = placeName(c);
    driveLoading(c === 'auto' ? tx('Zufällige Stadt', 'Random town') : tx(name[0], name[1]));
    setTimeout(() => {
      location.href = seedUrl(seed, mode, lessonId);
    }, 350);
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
  if ($('townThumb')) $('townThumb').src = placePic(shown);
  const name = c === 'auto' ? placeName('auto') : placeName(shown);
  if ($('townName'))
    $('townName').innerHTML =
      c === 'auto' ? bi(name[0] + ', jede Fahrt neu', name[1] + ', new every drive') : bi(name[0], name[1]);
  const activeGroup = cityGroupForPick(c)?.id || null;
  for (const card of $$('.townCard[data-town]')) card.setAttribute('aria-checked', String(card.dataset.town === c));
  for (const grp of $$('.townCard[data-city-group]')) {
    const isHit = grp.dataset.cityGroup === activeGroup;
    grp.dataset.checked = String(isHit);
    const hit = grp.querySelector('[data-city-hit]');
    if (hit) {
      hit.setAttribute('aria-checked', String(isHit));
      if (isHit) hit.dataset.town = c;
    }
    for (const pill of grp.querySelectorAll('.townAreaBtn[data-town]'))
      pill.setAttribute('aria-checked', String(pill.dataset.town === c));
  }
  if ($('menuOsm')) $('menuOsm').hidden = !here;
}

function townCard(key) {
  const areas = cityAreasOf(key);
  if (areas.length > 1) {
    const group = cityGroupForPick(key);
    const pic =
      '<img class="townPic" src="./brand/town-' + group.pic + '.jpg" alt="" loading="lazy" width="280" height="88">';
    const pills = areas
      .map(
        (a) =>
          '<button class="townAreaBtn" type="button" role="radio" aria-checked="false" data-town="' +
          a.pick +
          '" data-sfx="select">' +
          bi(a.areaDe, a.areaEn) +
          '</button>',
      )
      .join('');
    return (
      '<div class="townCard real grouped" data-city-group="' +
      group.id +
      '" data-checked="false">' +
      '<button class="townCardHit" type="button" role="radio" aria-checked="false" data-town="' +
      group.defaultPick +
      '" data-city-hit="' +
      group.id +
      '" data-sfx="select">' +
      pic +
      '<span class="townTxt">' +
      '<span class="townBadge">' +
      bi(group.badgeDe, group.badgeEn) +
      '</span>' +
      '<b>' +
      bi(group.de, group.en) +
      '</b><small>' +
      bi(group.lineDe, group.lineEn) +
      '</small></span></button>' +
      '<div class="townCardAreas" role="group" aria-label="Prüfgebiet · Test area">' +
      pills +
      '</div></div>'
    );
  }
  const name = placeName(key);
  const line = PLACE_LINES[key] || ['Nachbau einer echten Stadt', 'A real town, recreated'];
  const badge = PLACE_BADGES[key];
  const wide = key === 'auto' ? ' wide' : '';
  const pic =
    key === 'auto'
      ? '<span class="townPic shuffle">' + SHUFFLE + '</span>'
      : '<img class="townPic" src="' + placePic(key) + '" alt="" loading="lazy" width="280" height="88">';
  return (
    '<button class="townCard' +
    (isRealPlace(key) || cityPickOf(key) ? ' real' : '') +
    wide +
    '" type="button" role="radio" aria-checked="false" data-town="' +
    key +
    '" data-sfx="select">' +
    pic +
    '<span class="townTxt">' +
    (badge ? '<span class="townBadge">' + bi(badge[0], badge[1]) + '</span>' : '') +
    '<b>' +
    bi(name[0], name[1]) +
    '</b><small>' +
    bi(line[0], line[1]) +
    '</small></span></button>'
  );
}

function townPick(key, { close = false } = {}) {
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
  if (close && onPicked) setTimeout(onPicked, 160);
}

function pickRandomTown() {
  townWanted = true;
  townPick('auto');
}

export function startPracticeDrive(mode, { random = false } = {}) {
  const chosen = practiceModeOf(mode);
  SIM.opt.practiceMode = chosen;
  saveOpt();
  if (random) pickRandomTown();
  busEmit('modeSelected', chosen);
  APP.startDrive(chosen);
}

function renderPlaceGrid(container) {
  if (!container) return;
  const groups = PLACE_GROUPS.map((g) => {
    if (g.id === 'more')
      return (
        '<details class="townMore"><summary>' +
        bi(g.title[0], g.title[1]) +
        '</summary><div class="townMoreGrid">' +
        g.keys.map(townCard).join('') +
        '</div></details>'
      );
    return '<p class="townGroup">' + bi(g.title[0], g.title[1]) + '</p>' + g.keys.map(townCard).join('');
  }).join('');
  container.innerHTML =
    groups +
    '<p class="townOsm">' +
    bi(
      'Echte Städte: Straßen, Ampeln und Tempolimits wie in echt. ',
      'Real cities: streets, lights and speed limits as in real life. ',
    ) +
    OSM +
    '</p>';
  const picks = [...container.querySelectorAll('button[data-town]')];
  for (const btn of picks) btn.addEventListener('click', () => townPick(btn.dataset.town, { close: true }));
  container.addEventListener('keydown', (ev) => {
    const fwd = ev.key === 'ArrowRight' || ev.key === 'ArrowDown';
    const back = ev.key === 'ArrowLeft' || ev.key === 'ArrowUp';
    if (!fwd && !back) return;
    const visible = picks.filter((c) => c.offsetParent !== null);
    const i = visible.indexOf(document.activeElement);
    if (i < 0) return;
    ev.preventDefault();
    visible[(i + (fwd ? 1 : visible.length - 1)) % visible.length].focus();
  });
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
  if (!$('townGrid')) return;
  if (/[?&](town|seed)=/.test(location.search)) {
    const here = realTown();
    SIM.opt.town = here ? here.id : 'auto';
    SIM.opt.city = !!here && MAP.city;
    saveOpt();
  }
  renderPlaceGrid($('townGrid'));
  $('menuOsm').innerHTML = OSM;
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
      if (go === 'picker' && !navigator.webdriver && APP.openFreePicker) APP.openFreePicker();
      else APP.startDrive(go in MODES ? go : 'exam');
    }, 300);
}
