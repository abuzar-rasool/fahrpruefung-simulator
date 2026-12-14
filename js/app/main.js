import { busEmit, busOn } from '../core/events.js';
import { MAP, buildPieceMap, cityGraphUrl, defaultToCity, pinTown, setCityGraph } from '../core/map.js';
import { useFitTable } from '../core/kerbs.js';
import { DT, SIM } from '../core/state.js';
import { setRng } from '../core/util.js';
import { AP, apStart } from '../sim/autopilot.js';
import { driveStep, recoverCar, startSimDrive } from '../sim/drive.js';
import { EX } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { INPUT, readControls } from '../input/controls.js';
import { HT, htTick } from '../input/headtrack.js';
import { lookStep } from '../input/look.js';
import { render } from '../render/view.js';
import { audio, audioInit, audioUpdate, sfx } from '../audio/sound.js';
import { APP } from '../ui/actions.js';
import { $ } from '../ui/dom.js';
import { hudUpdate, showInstr, toast } from '../ui/hud.js';
import { faceGuardStep, lookKeysApply, obDriveStart, obFrame, obGate, obHud } from '../ui/onboard.js';
import { camViewBind, camViewDraw } from '../ui/camview.js';
import { modeOf } from '../ui/modes.js';
import { showReport } from '../ui/report.js';
import { newTownGate, seedUiInit } from '../ui/seedui.js';
import { bindOptions, camApply, loadKeyLayout, loadOpt, renderKeys, saveOpt } from '../ui/settings.js';
import { bindInput } from './keys.js';
import { analyticsInit, analyticsPhoneGate } from './analytics.js';
import { phoneBlocked, showPhoneGate } from './device.js';
import { preload } from './preload.js';
import { LOAD_WEIGHTS, loadDone, loadProgress } from './progress.js';

export function startDrive(mode, practice = false) {
  if (!practice && !newTownGate(mode)) return;
  menuDemo = false;
  busEmit('beforeDrive', mode);
  SIM.mode = mode;
  SIM.help = mode !== 'exam';
  $('drive').classList.toggle('real', !SIM.help);
  setRng(Math.random);
  startSimDrive(mode, practice);
  EX.onSay = showInstr;
  EX.onFault = toast;
  EX.onFinish = () => {
    setTimeout(() => showReport(), 1800);
  };
  $('toasts').innerHTML = '';
  $('chip').hidden = true;
  SIM.exList = [];
  SIM.lastFault = null;
  SIM.praiseT = -1e9;
  for (const id of ['menu', 'pause', 'crash', 'report', 'tip', 'faceWait']) $(id).hidden = true;
  $('drive').hidden = false;
  SIM.state = 'drive';
  SIM.acc = 0;
  obDriveStart();
  audioInit();
  if (audio && audio.ctx.state === 'suspended') audio.ctx.resume();
  const opening = modeOf(mode);
  showInstr(opening.first[0], opening.first[1], opening.icon);
  busEmit('driveStart', mode);
}
export function recover() {
  recoverCar();
  $('crash').hidden = true;
  SIM.state = 'drive';
}
export function step(dt) {
  driveStep(dt, readControls(), (t) => lookStep(t, HT));
  if (EX.crash && SIM.state === 'drive') {
    if (AP.on) AP.on = false;
    sfx('crash');
    SIM.state = 'crash';
    $('crashDe').textContent = EX.crash.de;
    $('crashEn').textContent = EX.crash.en;
    $('crash').hidden = false;
  }
  busEmit('step', dt);
}
const MENU_DEMO =
  !navigator.webdriver &&
  !/[?&]nointro/.test(location.search) &&
  !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
let menuDemo = false;
function menuDemoStart(fresh) {
  if (!MENU_DEMO) return;
  EX.onSay = null;
  EX.onFault = null;
  EX.onFinish = null;
  if (fresh) startSimDrive('demo', true);
  else {
    apStart();
    P.hand = false;
  }
  menuDemo = true;
  SIM.acc = 0;
}
function menuDemoStep(real) {
  if (!menuDemo) return;
  SIM.acc += real;
  let n = 0;
  while (SIM.acc >= DT && n < 4) {
    driveStep(DT, readControls(), null);
    SIM.acc -= DT;
    n++;
  }
  if (n >= 4) SIM.acc = 0;
  if (EX.phase !== 'drive' || EX.crash || !AP.on) menuDemoStart(true);
}
const menuDemoVisible = () => SIM.state === 'menu' || (SIM.state === 'onboard' && SIM.obStage);

export function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - SIM.last) / 1000 || 0);
  SIM.last = now;
  htTick();
  if (SIM.state === 'onboard') obFrame(real);
  if (menuDemoVisible()) menuDemoStep(real);
  if (SIM.state === 'look' || SIM.state === 'drive') faceGuardStep();
  if (SIM.state === 'drive') {
    SIM.acc += real * SIM.speed;
    let n = 0;
    const cap = 4 * SIM.speed;
    while (SIM.acc >= DT && n < cap) {
      step(DT);
      SIM.acc -= DT;
      n++;
      if (SIM.state !== 'drive') break;
    }
    if (n >= cap) SIM.acc = 0;
    hudUpdate();
    obHud();
    camViewDraw();
  }
  audioUpdate(real);
  render();
}

const CITY_LABEL = { de: 'Der Stadtplan wird geladen', en: 'Loading the city map' };
function cityProgress(done) {
  const share = LOAD_WEIGHTS.download / Object.values(LOAD_WEIGHTS).reduce((a, b) => a + b, 0);
  loadProgress({ stage: 'city', label: CITY_LABEL, done, total: 2, fraction: share + 0.03 * done });
}
function boot() {
  if (phoneBlocked()) {
    showPhoneGate();
    analyticsPhoneGate();
    loadDone({ phoneGate: true });
    return;
  }
  Object.assign(APP, { startDrive: (mode) => obGate(mode, startDrive), recover });
  loadOpt();
  INPUT.lookKeys = false;
  lookKeysApply();
  analyticsInit();
  bindOptions();
  camViewBind(saveOpt);
  renderKeys();
  bindInput();
  defaultToCity(location.search, SIM.opt);
  pinTown(location.search, SIM.opt);
  if (import.meta.env?.DEV) {
    const query = new URLSearchParams(location.search);
    const id = query.get('district');
    if (query.has('street') && id && /^[a-z0-9][a-z0-9-]*$/.test(id)) {
      Object.assign(MAP, { district: id, town: id, city: true, cityOnly: true });
    }
  }
  const city = MAP.city
    ? Promise.all([
        fetch(cityGraphUrl(MAP.town)).then((r) => r.json()),
        MAP.district
          ? null
          : fetch(cityGraphUrl(MAP.town).replace(/graph\.json$/, 'fits.json'))
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
      ]).then(([graph, fits]) => {
        useFitTable(fits);
        setCityGraph(graph);
        if (MAP.district && (graph.id !== MAP.district || !buildPieceMap(MAP.seed)))
          throw new Error('Unusable district');
        cityProgress(1);
        return new Promise((ok) => {
          requestAnimationFrame(() => setTimeout(ok, 0));
          setTimeout(ok, 100);
        });
      })
    : Promise.resolve();
  if (MAP.city) cityProgress(0);
  city
    .then(() => startSimDrive(MAP.district ? 'free' : 'exam'))
    .then(() => MAP.city && cityProgress(2))
    .then(() => preload(loadProgress))
    .then((result) => {
      camApply();
      loadKeyLayout();
      seedUiInit();
      loadDone(result);
      if (result.failed.includes('world')) return;
      if (import.meta.env?.DEV && MAP.info.city && new URLSearchParams(location.search).has('street')) {
        return import('../dev/street.js').then(({ runPreview }) => runPreview());
      }
      if (!/[?&]go=/.test(location.search)) menuDemoStart(false);
      busOn('menu', () => menuDemoStart(true));
      requestAnimationFrame(frame);
    })
    .catch((error) => {
      if (!MAP.district) throw error;
      console.error(error);
      $('bootKick').textContent = 'District unavailable. Run npm run cities to build it.';
    });
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();
if (navigator.webdriver || /[?&]debug\b/.test(location.search)) import('../dev/debug.js');
if (/[?&]live\b/.test(location.search)) import('../dev/livelog.js');
