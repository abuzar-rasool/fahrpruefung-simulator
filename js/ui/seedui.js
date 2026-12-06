import { MAP, TOWN_STYLES } from '../core/map.js';
import { SIM } from '../core/state.js';
import { APP } from './actions.js';
import { $, $$, bi, tx } from './dom.js';
import { saveOpt } from './settings.js';

const TOWN_LINES = {
  auto: ['Jede Fahrt eine neue Stadt', 'A new town for every drive'],
  klein: ['Vorgärten, Läden an der Hauptstraße', 'Front gardens, shops on the main road'],
  alt: ['Fachwerk, enge Straßen, viele Parker', 'Half-timbered, narrow streets, parked cars'],
  dorf: ['Große Gärten, wenig Verkehr', 'Big gardens, little traffic'],
  vorstadt: ['Moderne Häuser und Hecken', 'Modern houses and hedges'],
};
const SHUFFLE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 3.8c1.1 1.6 2.3 2.6 4.3 2.6H21M3 17h3.5c2 0 3.2-1 4.3-2.6M17.5 4 21 7l-3.5 3M17.5 14l3.5 3-3.5 3M13.2 9.6C14.3 8 15.5 7 17.5 7H21"/></svg>';
const townPic = (key) => './brand/town-' + key + '.jpg';
const seedQ = (k) => (location.search.match(new RegExp('[?&]' + k + '=(\\w+)')) || [])[1];
const seedKeep = () => {
  try {
    return localStorage.getItem('fahrsimKeepSeed') === '1';
  } catch (e) {
    return false;
  }
};
const seedUrl = (seed, go) =>
  location.pathname +
  '?seed=' +
  seed +
  (go ? '&go=' + go : '') +
  (/[?&]nointro/.test(location.search) ? '&nointro' : '');
const choice = () => (SIM.opt.townStyle in TOWN_STYLES ? SIM.opt.townStyle : 'auto');
let seedDrives = 0;
let townWanted = false;

export function townPending() {
  const c = choice();
  return c === 'auto' ? townWanted : c !== MAP.style;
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
    driveLoading(c === 'auto' ? tx('Neue Stadt', 'New town') : tx(TOWN_STYLES[c].de, TOWN_STYLES[c].en));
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
  el.textContent = tx(
    'Strecke Nr. ' + MAP.seed + ' (' + (i.km || '?') + ' km)',
    'Route no. ' + MAP.seed + ' (' + (i.km || '?') + ' km)',
  );
}

export function townRefresh() {
  const c = choice();
  const shown = c === 'auto' ? MAP.style : c;
  const style = TOWN_STYLES[shown];
  if (style) $('townThumb').src = townPic(shown);
  const name = style ? [style.de, style.en] : ['Stadt', 'Town'];
  $('townName').innerHTML =
    c === 'auto' ? bi(name[0] + ', jede Fahrt neu', name[1] + ', new every drive') : bi(name[0], name[1]);
  for (const card of $$('#townGrid .townCard')) card.setAttribute('aria-checked', String(card.dataset.town === c));
}

function townCards() {
  const keys = ['auto', ...Object.keys(TOWN_STYLES)];
  $('townGrid').innerHTML = keys
    .map((k) => {
      const name = k === 'auto' ? ['Überrasch mich', 'Surprise me'] : [TOWN_STYLES[k].de, TOWN_STYLES[k].en];
      const pic =
        k === 'auto'
          ? '<span class="townPic shuffle">' + SHUFFLE + '</span>'
          : '<img class="townPic" src="' + townPic(k) + '" alt="" loading="lazy" width="280" height="88">';
      return (
        '<button class="townCard" type="button" role="radio" aria-checked="false" data-town="' +
        k +
        '" data-sfx="select">' +
        pic +
        '<span class="townTxt"><b>' +
        bi(name[0], name[1]) +
        '</b><small>' +
        bi(TOWN_LINES[k][0], TOWN_LINES[k][1]) +
        '</small></span></button>'
      );
    })
    .join('');
  for (const card of $$('#townGrid .townCard'))
    card.addEventListener('click', () => {
      const k = card.dataset.town;
      if (k === 'auto' && choice() !== 'auto') townWanted = true;
      SIM.opt.townStyle = k;
      saveOpt();
      townRefresh();
    });
}

export function seedUiInit() {
  if (!$('townGrid')) return;
  townCards();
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
      APP.startDrive(go);
    }, 300);
}
