import { MAP } from '../core/map.js';
import { envTexturesReady } from '../render/env.js';
import { completeStreet, init3D, warmUp } from '../render/view.js';
import { fetchModels } from '../render/model-files.js';
import { loadPictures } from '../render/surfaces.js';
import { loadModels } from '../render/world.js';
import { voicePrefetch } from '../audio/sound.js';
import { OPENING_LINES } from '../ui/modes.js';
import { busOn } from '../core/events.js';
import { STREET } from '../render/street-parts.js';
import { STREET_LABEL } from '../ui/street-wait.js';
import { keepFiles } from './keep-files.js';
import { resumes } from './lost-picture.js';
import { LOAD_WEIGHTS, loadMeasure } from './progress.js';

const paint = () =>
  new Promise((ok) => {
    requestAnimationFrame(() => setTimeout(ok, 0));
    setTimeout(ok, 100);
  });

const within = (promise, ms) => Promise.race([promise, new Promise((ok) => setTimeout(ok, ms))]);

function voiceDownload() {
  const state = { done: 0, total: 0, listen: null, finished: null };
  state.finished = voicePrefetch(OPENING_LINES, (done, total) => {
    Object.assign(state, { done, total });
    if (state.listen) state.listen(done, total);
  }).catch(() => {});
  return state;
}

async function models(report) {
  await fetchModels();
  await within(loadModels(report), 60000);
}

async function world(report) {
  await paint();
  await init3D();
  if (import.meta.env?.DEV && MAP.info.city && new URLSearchParams(location.search).has('street')) {
    const { streetPreview } = await import('../dev/street.js');
    streetPreview();
  }
  await within(envTexturesReady(), 15000);
  report(1, 1);
}

async function shaders(report, voice, stages) {
  await paint();
  stages.pictures = Math.round((await within(warmUp(report), 20000)) ?? 0);
}

async function audio(report, voice) {
  voice.listen = report;
  report(voice.done, voice.total);
  await within(voice.finished, 8000);
}

const has = (name) => document.documentElement.classList.contains(name);

async function street(report) {
  const drivable = new Promise((ok) => {
    busOn('streetPart', (done, total) => {
      report(done, total);
      if (STREET.state.drivable) ok(null);
    });
  });
  const complete = completeStreet();
  complete.then(keepFiles);
  if (has('boot-skip')) await complete;
  else if (resumes() || has('boot-quick')) await drivable;
}

const STAGES = [
  {
    stage: 'models',
    label: { de: 'Fahrzeuge und Schilder werden geladen', en: 'Loading vehicles and signs' },
    run: models,
  },
  { stage: 'world', label: { de: 'Die Stadt wird gebaut', en: 'Building the town' }, run: world },
  { stage: 'shaders', label: { de: 'Grafik wird vorbereitet', en: 'Preparing the graphics' }, run: shaders },
  {
    stage: 'audio',
    label: { de: 'Die Stimme des Prüfers wird geladen', en: "Loading the examiner's voice" },
    run: audio,
  },
  { stage: 'street', label: STREET_LABEL, run: street },
];

export async function preload(onProgress) {
  const begin = performance.now();
  const sum = Object.values(LOAD_WEIGHTS).reduce((total, weight) => total + weight, 0);
  const result = { ms: 0, sincePageStart: 0, stages: {}, failed: [] };
  fetchModels().catch(() => {});
  loadPictures();
  const voice = voiceDownload();
  const download = performance.getEntriesByName('preload:download')[0];
  if (download) result.stages.download = Math.round(download.duration);
  let base = LOAD_WEIGHTS.download / sum;
  let shown = base;
  for (const [index, s] of STAGES.entries()) {
    const goesOn = index === STAGES.length - 1;
    const end = goesOn ? 1 : base + LOAD_WEIGHTS[s.stage] / sum;
    const last = { done: 0, total: 0 };
    const tell = (fraction) => {
      try {
        onProgress({ stage: s.stage, label: s.label, done: last.done, total: last.total, fraction });
      } catch (e) {}
    };
    const report = (done, total) => {
      if (!goesOn && result.stages[s.stage] !== undefined) return;
      Object.assign(last, { done, total });
      shown = Math.max(shown, base + (end - base) * (total > 0 ? Math.min(1, done / total) : 0));
      tell(shown);
    };
    const start = performance.now();
    report(0, 0);
    try {
      await s.run(report, voice, result.stages);
    } catch (e) {
      result.failed.push(s.stage);
      console.warn('[preload] ' + s.stage, e);
    }
    if (!goesOn && last.total) {
      base = shown = end;
      tell(end);
    }
    result.stages[s.stage] = Math.round(performance.now() - start);
    loadMeasure(s.stage, start);
  }
  result.ms = Math.round(performance.now() - begin);
  result.sincePageStart = Math.round(performance.now());
  loadMeasure('total', begin);
  return result;
}
