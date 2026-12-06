import { MAP, REAL_TOWNS, TOWN_STYLES, realTown, townStyle } from '../core/map.js';
import { SIM } from '../core/state.js';
import { saveOpt } from './settings.js';
import { APP } from './actions.js';
import { $ } from './dom.js';
import { busEmit } from '../core/events.js';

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
  (realTown() ? '&town=' + realTown().id : '') +
  (go ? '&go=' + go : '') +
  (/[?&]nointro/.test(location.search) ? '&nointro' : '');
let seedDrives = 0;

export function newTownGate(mode) {
  if (seedDrives > 0 && !seedKeep() && !navigator.webdriver) {
    location.href = seedUrl(1 + Math.floor(Math.random() * 99998), mode);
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
  const where = realTown() ? realTown().de + ', ' : '';
  el.textContent =
    where +
    'Strecke Nr. ' +
    MAP.seed +
    ' (' +
    (i.km || '?') +
    ' km) – mit dieser Nummer im Menü wiederholbar · Route no. ' +
    MAP.seed +
    ' – enter this number in the menu to drive it again';
}
export function seedUiInit() {
  const menu = $('menu');
  if (!menu) return;
  const box = document.createElement('div');
  box.id = 'seedBox';
  box.style.cssText =
    'margin:12px auto 0;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;font-size:14px;opacity:.92';
  box.innerHTML =
    '<label for="seedIn"><span class="bi"><span class="de">Stadt und Strecke Nr.</span><span class="en">Town and route no.</span></span></label><input id="seedIn" inputmode="numeric" size="6" style="width:84px;padding:5px 8px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;text-align:center"><button id="seedGo" type="button" style="padding:5px 12px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;cursor:pointer"><span class="bi"><span class="de">Laden</span><span class="en">Load</span></span></button><button id="seedNew" type="button" style="padding:5px 12px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;cursor:pointer"><span class="bi"><span class="de">Neue Stadt</span><span class="en">New town</span></span></button><label style="display:flex;gap:6px;align-items:center"><input id="seedKeep" type="checkbox"><span class="bi"><span class="de">gleiche Strecke wiederholen</span><span class="en">repeat this route</span></span></label>';
  const modes = menu.querySelector('.mode');
  if (modes) modes.parentElement.insertAdjacentElement('afterend', box);
  else menu.appendChild(box);
  const inp = $('seedIn');
  const kp = $('seedKeep');
  inp.value = MAP.seed;
  kp.checked = seedKeep();
  const load = () => {
    const v = parseInt(inp.value, 10);
    if (v > 0) location.href = seedUrl(v);
  };
  $('seedGo').onclick = load;
  inp.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') load();
  });
  const autoStyle = realTown() ? realTown().style : townStyle(MAP.seed);
  const st = document.createElement('label');
  st.htmlFor = 'townStyle';
  st.innerHTML =
    '<span class="bi"><span class="de">Stadtbild</span><span class="en">Town style</span></span> <select id="townStyle" style="padding:5px 8px;border-radius:8px;border:1px solid #8884;background:#1b1f24;color:inherit;font:inherit"><option value="auto">passend zur Nummer (' +
    TOWN_STYLES[autoStyle].de +
    ') · by number (' +
    TOWN_STYLES[autoStyle].en +
    ')</option>' +
    Object.entries(TOWN_STYLES)
      .map(([k, v]) => '<option value="' + k + '">' + v.de + ' · ' + v.en + '</option>')
      .join('') +
    '</select>';
  const tp = document.createElement('label');
  tp.htmlFor = 'townPick';
  tp.innerHTML =
    '<span class="bi"><span class="de">Stadt</span><span class="en">Town</span></span> <select id="townPick" style="padding:5px 8px;border-radius:8px;border:1px solid #8884;background:#1b1f24;color:inherit;font:inherit"><option value="auto">Erfundene Stadt · Generated town</option>' +
    REAL_TOWNS.map((t) => '<option value="' + t.id + '">' + t.de + ' (' + t.centre + ')</option>').join('') +
    '</select>';
  box.appendChild(tp);
  if (realTown()) {
    const osm = document.createElement('small');
    osm.style.cssText = 'flex-basis:100%;text-align:center;opacity:.7';
    osm.innerHTML =
      'Kartendaten · Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" style="color:inherit">OpenStreetMap</a>-Mitwirkende, ODbL';
    box.appendChild(osm);
  }
  const pick = $('townPick');
  pick.value = realTown() ? realTown().id : 'auto';
  pick.onchange = () => {
    SIM.opt.town = pick.value;
    MAP.town = null;
    saveOpt();
    busEmit('townChanged', pick.value);
    location.href = seedUrl(MAP.seed);
  };
  box.appendChild(st);
  const sel = $('townStyle');
  sel.value = SIM.opt.townStyle in TOWN_STYLES ? SIM.opt.townStyle : 'auto';
  sel.title = 'Jetzt: ' + TOWN_STYLES[MAP.style].de + ' · Now: ' + TOWN_STYLES[MAP.style].en;
  sel.onchange = () => {
    SIM.opt.townStyle = sel.value;
    saveOpt();
    busEmit('townStyleChanged', sel.value);
    location.href = seedUrl(MAP.seed);
  };
  $('seedNew').onclick = () => {
    location.href = seedUrl(1 + Math.floor(Math.random() * 99998));
  };
  kp.onchange = () => {
    try {
      localStorage.setItem('fahrsimKeepSeed', kp.checked ? '1' : '0');
    } catch (e) {}
  };
  const go = seedQ('go');
  if (go)
    setTimeout(() => {
      seedDrives = 0;
      APP.startDrive(go);
    }, 300);
}
