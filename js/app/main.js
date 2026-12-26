import { canDrive, connected, openWorld, prepareStart, preparing, workOnWorld } from './connected.js';
import { busEmit, busOn } from '../core/events.js';
import {
  MAP,
  buildPieceMap,
  cityFacts,
  cityGraphUrl,
  defaultToCity,
  pinTown,
  setCityGraph,
  wholeCity,
} from '../core/map.js';
import { CITY_BY_ID } from '../data/cities.js';
import { factsUrl } from '../core/facts.js';
import { loadBays } from '../core/bays.js';
import { housesUrl, loadHouses } from '../core/pavement-houses.js';
import { useFitTable } from '../core/kerbs.js';
import { tryWorlds } from '../core/place-maps.js';
import { DT, SIM } from '../core/state.js';
import { pictureClock, runSteps } from '../core/picture-clock.js';
import { mulberry32, setRng } from '../core/util.js';
import { chooseRound, enoughPlaces } from '../core/topic-round.js';
import { lastRound, loadProgress as learned, rememberRound, saveProgress } from '../core/learning.js';
import { AP, apStart } from '../sim/autopilot.js';
import { canKeepDriving, driveStep, jumpToSpot, keepDriving, recoverCar, startSimDrive } from '../sim/drive.js';
import { EX } from '../sim/examiner.js';
import { ACC, accidentStep, startAccident } from '../sim/accident.js';
import { P } from '../sim/player.js';
import { INPUT, padSettle, readControls } from '../input/controls.js';
import { placesFor } from '../sim/topic-places.js';
import { HT, htTick } from '../input/headtrack.js';
import { lookStep } from '../input/look.js';
import { behindThePlacePicture, drawFrame, noGraphics } from '../render/view.js';
import { crashSounds } from '../audio/crash-sounds.js';
import { audio, audioInit, audioUpdate, impact, sfx, speakStop } from '../audio/sound.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from '../ui/actions.js';
import { $ } from '../ui/dom.js';
import { hudClear, hudUpdate, showInstr, toast } from '../ui/hud.js';
import { faceGuardStep, lookKeysApply, obDriveStart, obFrame, obHud } from '../ui/onboard.js';
import { camViewBind, camViewDraw } from '../ui/camview.js';
import { crashOpen, togglePause } from '../ui/menu.js';
import { useFacts } from '../ui/hotspots.js';
import { modeOf } from '../ui/modes.js';
import { shortInstruction } from '../ui/instrshort.js';
import { lessonById, lessonClear, lessonSpotFor, lessonStart, lessonTick, withKeys } from '../ui/lesson-run.js';
import { recordTest, showReport } from '../ui/report.js';
import { lessonAgain, openTopicRound } from '../ui/again.js';
import { fullscreenForDrive } from '../ui/fullscreen.js';
import { refreshHome } from '../ui/home.js';
import { currentPlace, newTownGate, seedUiInit, wantedWorld } from '../ui/seedui.js';
import { practiceStart } from '../sim/place-spots.js';
import { bindOptions, camApply, loadKeyLayout, loadOpt, renderKeys, saveOpt } from '../ui/settings.js';
import { bindInput } from './keys.js';
import { analyticsInit } from './analytics.js';
import { followFacts, startFacts } from './city-facts.js';
import { bindInterrupts, driveCovered } from './interrupts.js';
import { bindLostPicture, resumeDrive, resumeTown } from './lost-picture.js';
import { whenStreetComplete } from '../ui/street-wait.js';
import { askForCityPictures } from '../render/city-pictures.js';
import { preloadFleet } from '../render/fleet.js';
import { preload } from './preload.js';
import { LOAD_WEIGHTS, loadDone, loadFail, loadProgress } from './progress.js';

let finishTimer = null;

const RESULT_DELAY_MS = 1800;
const RESULT_RETRY_MS = 250;
function resultSoon(runId, wait) {
  finishTimer = setTimeout(() => {
    finishTimer = null;
    if (SIM.runId !== runId || EX.phase !== 'done' || ['menu', 'report'].includes(SIM.state)) return;
    if (SIM.state === 'drive') showReport({ endedEarly: false });
    else resultSoon(runId, RESULT_RETRY_MS);
  }, wait);
}

export function startDrive(mode, practice = false, wanted = null) {
  if (!practice && !newTownGate(mode, wanted ? wanted.id : '')) return;
  fullscreenForDrive();
  whenStreetComplete(() => startNow(mode, practice, wanted));
}
let asked = 0;
function startNow(mode, practice, wanted) {
  const spot = wanted ? lessonSpotFor(wanted) : mode === 'free' ? SIM.freeSpot || null : null;
  if (connected()) {
    const turn = ++asked;
    prepareStart(mode, spot)
      .then((result) => {
        if (!result || turn !== asked) return;
        if (mode === 'free' && !wanted) SIM.freeSpot = result.spot;
        beginDrive(mode, practice, wanted, result.spot);
      })
      .catch((error) => {
        console.error(error);
        loadFail('city');
      });
    return;
  }
  beginDrive(mode, practice, wanted, spot);
}
function beginDrive(mode, practice, wanted, spot) {
  const lesson = wanted?.onboarding && !spot?.intro ? null : wanted;
  if (finishTimer) {
    clearTimeout(finishTimer);
    finishTimer = null;
  }
  menuDemo = false;
  if (!lesson) lessonClear();
  busEmit('beforeDrive', mode);
  useMode(mode, lesson);
  setRng(connected() ? mulberry32(MAP.seed) : Math.random);
  if (wanted && !wanted.again) SIM.freeSpot = wanted.junction || spot?.intro ? null : spot;
  SIM.learned = learned();
  startSimDrive(mode, practice, spot);
  if (lesson) lessonStart(lesson, EX.dist);
  speakStop();
  EX.onSay = lesson && lesson.hud === 'lesson' ? null : showInstr;
  showDrive();
  audioInit();
  if (audio && audio.ctx.state === 'suspended') audio.ctx.resume();
  const opening = modeOf(mode);
  if (lesson && !lesson.again && !lesson.junction) {
    uiSfx('reveal');
  } else if (spot && spot.introDe) {
    showSpot(spot, opening.icon);
  } else {
    showInstr(opening.first[0], opening.first[1], opening.icon);
  }
  busEmit('driveStart', mode);
}
function useMode(mode, lesson = null) {
  SIM.runId = (SIM.runId || 0) + 1;
  SIM.mode = mode;
  SIM.help = mode !== 'exam';
  const driveEl = $('drive');
  driveEl.dataset.mode = mode;
  driveEl.dataset.hud = lesson ? lesson.hud : mode === 'exam' ? 'exam' : 'city';
  driveEl.dataset.lesson = lesson ? lesson.id : '';
  driveEl.classList.toggle('real', !SIM.help);
}
function showDrive() {
  const { runId } = SIM;
  EX.onFault = toast;
  EX.onFinish = () => resultSoon(runId, RESULT_DELAY_MS);
  SIM.exList = [];
  SIM.lastFault = null;
  SIM.praiseT = -1e9;
  for (const id of ['menu', 'pause', 'crash', 'report', 'tip', 'faceWait', 'start', 'freeSpot'])
    if ($(id)) $(id).hidden = true;
  $('keptTag').hidden = !EX.test;
  $('drive').hidden = false;
  SIM.state = 'drive';
  SIM.acc = 0;
  obDriveStart();
}
export function driveOn() {
  if (!canKeepDriving()) return;
  speakStop();
  hudClear();
  recordTest();
  busEmit('keptDriving', EX.stopped.code);
  useMode('train');
  EX.onSay = showInstr;
  keepDriving();
  showDrive();
}
function showSpot(spot, fallbackIcon) {
  const start = shortInstruction('Freies Fahren.', '');
  const { task } = spot;
  const short = task
    ? {
        ...start,
        k: spot.v ? 'hint' : start.k,
        de: task.taskDe,
        en: task.taskEn,
        subDe: `${withKeys(task.tipDe)}\n${spot.de}`,
        subEn: `${withKeys(task.tipEn)}\n${spot.en}`,
      }
    : spot.roam
      ? {
          ...start,
          k: 'hint',
          de: 'Fahr, wohin du möchtest',
          en: 'Drive wherever you like',
          subDe: spot.de,
          subEn: spot.en,
        }
      : { ...start, subDe: spot.de || '', subEn: spot.en || '' };
  showInstr(withKeys(spot.introDe), withKeys(spot.introEn), spot.icon || fallbackIcon, { silent: true, short });
}
export function startLesson(lessonId) {
  const lesson = lessonById(lessonId);
  if (!lesson) return;
  startDrive(lesson.mode || 'free', false, lesson);
}
export function startAgain(at) {
  const lesson = lessonAgain(at);
  if (lesson) startDrive(lesson.mode, true, lesson);
}
export function startTopic(topicId) {
  const places = placesFor(MAP, topicId, practiceStart(currentPlace()));
  if (!enoughPlaces(places)) return;
  const progress = learned();
  const seed = Math.floor(Math.random() * 2 ** 32);
  const chosen = chooseRound(places, mulberry32(seed), lastRound(progress, MAP.town, topicId));
  const ids = chosen.map(({ id }) => id);
  saveProgress(rememberRound(progress, MAP.town, topicId, ids));
  openTopicRound(topicId, chosen);
  SIM.freeSpot = null;
  startAgain(0);
}
export function jumpSpot(spot) {
  if (connected()) {
    SIM.freeSpot = spot;
    startDrive('free', true);
    return;
  }
  if (!jumpToSpot(spot)) return;
  lessonClear();
  EX.onSay = showInstr;
  const driveEl = $('drive');
  if (driveEl) {
    driveEl.dataset.hud = 'city';
    driveEl.dataset.lesson = '';
  }
  for (const id of ['pause', 'crash', 'tip', 'start', 'freeSpot']) if ($(id)) $(id).hidden = true;
  SIM.state = 'drive';
  SIM.acc = 0;
  hudClear();
  if (spot.introDe) showSpot(spot, '›');
}
export function recover() {
  recoverCar();
  $('crash').hidden = true;
  SIM.state = 'drive';
}
const showDark = (dark) => {
  $('accidentDark').hidden = !dark;
};
function accidentOpen(crash) {
  INPUT.held.clear();
  SIM.state = 'accident';
  showDark(startAccident(crash, P).dark);
}
function accidentGo(dt) {
  const over = accidentStep(dt, P);
  showDark(!!ACC.now?.dark);
  if (over) crashOpen(EX.crash);
  busEmit('step', dt);
}
export function step(dt) {
  if (SIM.state === 'accident') {
    accidentGo(dt);
    return;
  }
  driveStep(dt, readControls(), (t) => lookStep(t, HT));
  if (EX.crash && SIM.state === 'drive') {
    if (AP.on) AP.on = false;
    if (EX.crash.impact) accidentOpen(EX.crash);
    else {
      sfx('crash');
      crashOpen(EX.crash);
    }
  }
  if (SIM.state === 'drive') lessonTick(P, EX, () => showReport({ lessonCompleted: true }));
  busEmit('step', dt);
}
const MENU_DEMO =
  !navigator.webdriver &&
  !/[?&]nointro/.test(location.search) &&
  !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
let menuDemo = false;
function menuDemoStart(fresh) {
  if (!MENU_DEMO || connected()) return;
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
  runSteps(real, 4, () => {
    driveStep(DT, readControls(), null);
    return true;
  });
  if (EX.phase !== 'drive' || EX.crash || !AP.on) menuDemoStart(true);
}
const menuDemoVisible = () => SIM.state === 'menu' || (SIM.state === 'onboard' && SIM.obStage);

const steady = pictureClock();
export function frame(now) {
  requestAnimationFrame(frame);
  const startedAt = performance.now();
  const real = Math.min(0.1, (now - SIM.last) / 1000 || 0);
  const played = steady(real);
  SIM.last = now;
  workOnWorld();
  htTick();
  if (SIM.state === 'onboard') obFrame(real);
  if (menuDemoVisible() && !behindThePlacePicture()) menuDemoStep(played);
  if (SIM.state === 'look' || SIM.state === 'drive') faceGuardStep();
  const running = () => SIM.state === 'drive' || SIM.state === 'accident';
  if (running()) {
    runSteps(played * SIM.speed, 4 * SIM.speed, () => {
      if (!running()) return false;
      if (!canDrive() || driveCovered()) {
        SIM.acc = 0;
        return false;
      }
      step(DT);
      return true;
    });
    hudUpdate();
    obHud();
    camViewDraw();
  } else padSettle();
  audioUpdate(real);
  followFacts({ x: P.x, z: P.z });
  if (!preparing()) drawFrame(now, startedAt);
}

const CITY_LABEL = { de: 'Der Stadtplan wird geladen', en: 'Loading the city map' };
function cityProgress(done) {
  const share = LOAD_WEIGHTS.download / Object.values(LOAD_WEIGHTS).reduce((a, b) => a + b, 0);
  loadProgress({ stage: 'city', label: CITY_LABEL, done, total: 2, fraction: share + 0.03 * done });
}
function boot() {
  busOn('accidentOver', () => showDark(false));
  busOn('impact', (hit) => {
    for (const [strength, material] of crashSounds(hit)) impact(strength, material, hit);
  });
  Object.assign(APP, {
    startDrive: (mode) => startDrive(mode),
    startLesson,
    startAgain,
    startTopic,
    recover,
    driveOn,
    jumpSpot,
    togglePause,
  });
  loadOpt();
  lookKeysApply();
  analyticsInit();
  bindOptions();
  camViewBind(saveOpt);
  renderKeys();
  bindInput();
  bindInterrupts();
  bindLostPicture();
  tryWorlds(location.search);
  const query = new URLSearchParams(location.search);
  const chosenWorld = () => query.get('world') || (query.has('town') || query.has('seed') ? '' : wantedWorld());
  if (!chosenWorld()) defaultToCity(location.search, SIM.opt);
  const world = chosenWorld();
  pinTown(location.search, SIM.opt);
  resumeTown();
  if (import.meta.env?.DEV) {
    const id = query.get('district');
    if (query.has('street') && id && /^[a-z0-9][a-z0-9-]*$/.test(id)) {
      Object.assign(MAP, { district: id, town: id, city: true, cityOnly: true });
    }
  }
  const citySpec = CITY_BY_ID[MAP.town];
  const isDistrictCity = Boolean(MAP.district || citySpec?.profile === 'district');
  let failure = 'download';
  let initial = null;
  const city =
    world && /^[a-z0-9][a-z0-9-]*$/.test(world)
      ? openWorld(world, query).then((start) => {
          initial = start;
          SIM.freeSpot = start.spot;
          cityProgress(1);
        })
      : MAP.city
        ? Promise.all([
            fetch(cityGraphUrl(MAP.town)).then((r) => {
              if (!r.ok) throw new Error('City graph unavailable: ' + r.status);
              return r.json();
            }),
            MAP.district || citySpec?.fits === false
              ? null
              : fetch(cityGraphUrl(MAP.town).replace(/graph\.json$/, 'fits.json'))
                  .then((r) => (r.ok ? r.json() : null))
                  .catch(() => null),
            fetch(factsUrl(cityGraphUrl(MAP.town)))
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
            loadBays(cityGraphUrl(MAP.town)),
            MAP.district || citySpec?.houses ? loadHouses(housesUrl(cityGraphUrl(MAP.town))) : null,
          ]).then(async ([graph, fits, facts, , houses]) => {
            failure = 'game';
            useFitTable(fits);
            graph.houses = houses;
            wholeCity(graph);
            setCityGraph(graph, await startFacts(graph, facts));
            if (isDistrictCity && (graph.id !== MAP.town || !buildPieceMap(MAP.seed)))
              throw new Error('Unusable district');
            cityProgress(1);
            return new Promise((ok) => {
              requestAnimationFrame(() => setTimeout(ok, 0));
              setTimeout(ok, 100);
            });
          })
        : Promise.resolve();
  if (MAP.city || world) {
    cityProgress(0);
    askForCityPictures();
    preloadFleet();
  }
  city
    .then(() => {
      failure = 'game';
      if (initial) {
        setRng(mulberry32(MAP.seed));
        startSimDrive(initial.mode, false, initial.spot);
      } else startSimDrive(isDistrictCity ? 'free' : 'exam');
    })
    .then(() => MAP.city && cityProgress(2))
    .then(() => preload(loadProgress))
    .then((result) => {
      camApply();
      loadKeyLayout();
      seedUiInit();
      refreshHome();
      if (result.failed.includes('models') || result.failed.includes('world')) {
        loadFail(noGraphics || (result.failed.includes('models') ? 'download' : failure));
        return;
      }
      loadDone(result);
      if (MAP.city && cityFacts()) useFacts(cityFacts());
      if (import.meta.env?.DEV && MAP.info.city && new URLSearchParams(location.search).has('street')) {
        return import('../dev/street.js').then(({ runPreview }) => runPreview());
      }
      if (resumeDrive(startDrive)) togglePause();
      else if (!/[?&]go=/.test(location.search)) menuDemoStart(false);
      busOn('menu', () => {
        asked++;
        menuDemoStart(true);
      });
      requestAnimationFrame(frame);
    })
    .catch((error) => {
      console.error(
        MAP.district
          ? 'District unavailable. Build it with npm run city:generate, see docs/ARCHITECTURE.md.'
          : 'Loading failed',
        error,
      );
      loadFail(failure);
    });
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();
if (navigator.webdriver || /[?&]debug\b/.test(location.search)) import('../dev/debug.js');
if (/[?&]live\b/.test(location.search)) import('../dev/livelog.js');
