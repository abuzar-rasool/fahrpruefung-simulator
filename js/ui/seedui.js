import { CITY_TOWN, MAP, REAL_TOWNS, TOWN_STYLES, realTown } from '../core/map.js';
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { APP } from './actions.js';
import { $, $$, bi, tx } from './dom.js';
import { saveOpt } from './settings.js';

export const TOWN_LINES = {
  auto: ['Jede Fahrt eine neue Stadt', 'A new town for every drive'],
  klein: ['Vorgärten, Läden an der Hauptstraße', 'Front gardens, shops on the main road'],
  alt: ['Fachwerk, enge Straßen, viele Parker', 'Half-timbered, narrow streets, parked cars'],
  dorf: ['Große Gärten, wenig Verkehr', 'Big gardens, little traffic'],
  vorstadt: ['Moderne Häuser und Hecken', 'Modern houses and hedges'],
  offenbach: ['Nachbau, Start am TÜV Hessen', 'Recreation, start at TÜV Hessen'],
  hanau: ['Nachbau, Start am TÜV', 'Recreation, start at the TÜV'],
  [CITY_TOWN + '-city']: ['Alle Straßen, echte Gebäude', 'Every street, real buildings'],
};
export const CITY_PICK = CITY_TOWN + '-city';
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
const townPic = (key) => './brand/town-' + (key === CITY_PICK ? CITY_TOWN : key) + '.jpg';
const isReal = (key) => REAL_TOWNS.some((t) => t.id === key);
const seedQ = (k) => (location.search.match(new RegExp('[?&]' + k + '=(\\w+)')) || [])[1];
const seedKeep = () => {
  try {
    return localStorage.getItem('fahrsimKeepSeed') === '1';
  } catch (e) {
    return false;
  }
};
const choice = () => {
  if (SIM.opt.city && SIM.opt.town === CITY_TOWN) return CITY_PICK;
  if (isReal(SIM.opt.town)) return SIM.opt.town;
  return SIM.opt.townStyle in TOWN_STYLES ? SIM.opt.townStyle : 'auto';
};
const seedUrl = (seed, go) =>
  location.pathname +
  '?seed=' +
  seed +
  (isReal(choice()) ? '&town=' + choice() : '') +
  (choice() === CITY_PICK ? '&town=' + CITY_TOWN + '&city=1&route=exam' : '') +
  (go ? '&go=' + go : '') +
  (/[?&]nointro/.test(location.search) ? '&nointro' : '');
const townName = (key) => {
  if (key === CITY_PICK) return ['Offenbach – ganze Stadt (Beta)', 'Offenbach – whole city (Beta)'];
  const real = REAL_TOWNS.find((t) => t.id === key);
  if (real) return [real.de, real.en];
  if (TOWN_STYLES[key]) return [TOWN_STYLES[key].de, TOWN_STYLES[key].en];
  return ['Überrasch mich', 'Surprise me'];
};
let seedDrives = 0;
let townWanted = false;

export function townNeedsBuild({ pick, builtTown, builtStyle, wantNew }) {
  if (isReal(pick) || pick === CITY_PICK) return builtTown !== pick;
  if (builtTown) return true;
  return pick === 'auto' ? wantNew : pick !== builtStyle;
}
export function townPending() {
  const here = realTown();
  return townNeedsBuild({
    pick: choice(),
    builtTown: here ? (MAP.city ? CITY_PICK : here.id) : null,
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

export function newTownGate(mode) {
  const another = seedDrives > 0 && !seedKeep();
  if (!navigator.webdriver && (another || townPending())) {
    const c = choice();
    const seed = seedKeep() && !another ? MAP.seed : 1 + Math.floor(Math.random() * 99998);
    const name = townName(c);
    driveLoading(c === 'auto' ? tx('Neue Stadt', 'New town') : tx(name[0], name[1]));
    setTimeout(() => {
      location.href = seedUrl(seed, mode);
    }, 350);
    return false;
  }
  seedDrives++;
  return true;
}
export function seedReportNote() {
  const r = $('report');
  if (!r) return;
  let el = $('seedRep');
  if (!el) {
    el = document.createElement('p');
    el.id = 'seedRep';
    el.style.cssText = 'opacity:.75;font-size:13px;margin:10px 0 0;text-align:center';
    (r.querySelector('.card') || r.firstElementChild || r).appendChild(el);
  }
  const i = MAP.info.route || {};
  const town = realTown();
  const where = town ? tx(town.de, town.en) + ', ' : '';
  el.textContent =
    where +
    tx(
      'Strecke Nr. ' + MAP.seed + ' (' + (i.km || '?') + ' km)',
      'Route no. ' + MAP.seed + ' (' + (i.km || '?') + ' km)',
    );
}

export function townRefresh() {
  const c = choice();
  const here = realTown();
  const shown = c === 'auto' ? (here ? here.id : MAP.style) : c;
  $('townThumb').src = townPic(shown);
  const name = townName(shown);
  $('townName').innerHTML =
    c === 'auto' ? bi(name[0] + ', jede Fahrt neu', name[1] + ', new every drive') : bi(name[0], name[1]);
  for (const card of $$('#townGrid .townCard')) card.setAttribute('aria-checked', String(card.dataset.town === c));
  $('menuOsm').hidden = !here;
}

function townCard(key) {
  const name = townName(key);
  const line = TOWN_LINES[key] || ['Nachbau einer echten Stadt', 'A real town, recreated'];
  const pic =
    key === 'auto'
      ? '<span class="townPic shuffle">' + SHUFFLE + '</span>'
      : '<img class="townPic" src="' + townPic(key) + '" alt="" loading="lazy" width="280" height="88">';
  return (
    '<button class="townCard' +
    (isReal(key) || key === CITY_PICK ? ' real' : '') +
    '" type="button" role="radio" aria-checked="false" data-town="' +
    key +
    '" data-sfx="select">' +
    pic +
    '<span class="townTxt"><b>' +
    bi(name[0], name[1]) +
    '</b><small>' +
    bi(line[0], line[1]) +
    '</small></span></button>'
  );
}

function townPick(key) {
  const before = choice();
  SIM.opt.city = key === CITY_PICK;
  if (isReal(key)) SIM.opt.town = key;
  else if (key === CITY_PICK) SIM.opt.town = CITY_TOWN;
  else {
    SIM.opt.town = 'auto';
    SIM.opt.townStyle = key;
    if (key === 'auto' && before !== 'auto') townWanted = true;
  }
  saveOpt();
  if (key !== before) busEmit('townChanged', key);
  townRefresh();
}

function townCards() {
  const generated = ['auto', ...Object.keys(TOWN_STYLES)];
  const real = REAL_TOWNS.map((t) => t.id).concat(CITY_PICK);
  $('townGrid').innerHTML =
    generated.map(townCard).join('') +
    '<p class="townGroup">' +
    bi('Echte Städte, nachgebaut', 'Real towns, recreated') +
    '</p>' +
    real.map(townCard).join('') +
    '<p class="townOsm">' +
    bi(
      'Straßen, Ampeln und Tempolimits wie in echt. Häuser und Läden sind erfunden. ',
      'Streets, lights and speed limits as in real life. Houses and shops are made up. ',
    ) +
    OSM +
    '</p>';
  for (const card of $$('#townGrid .townCard')) card.addEventListener('click', () => townPick(card.dataset.town));
}

export function seedUiInit() {
  if (!$('townGrid')) return;
  if (/[?&](town|seed)=/.test(location.search)) {
    const here = realTown();
    SIM.opt.town = here ? here.id : 'auto';
    SIM.opt.city = !!here && MAP.city;
    saveOpt();
  }
  townCards();
  $('menuOsm').innerHTML = OSM;
  const kp = $('seedKeep');
  kp.checked = seedKeep();
  kp.onchange = () => {
    try {
      localStorage.setItem('fahrsimKeepSeed', kp.checked ? '1' : '0');
    } catch (e) {}
  };
  townRefresh();
  const go = seedQ('go');
  if (go)
    setTimeout(() => {
      seedDrives = 0;
      APP.startDrive('exam');
    }, 300);
}
