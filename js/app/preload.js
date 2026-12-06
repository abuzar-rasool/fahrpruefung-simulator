import { envTexturesReady } from '../render/env.js';
import { init3D, warmUp } from '../render/view.js';
import { loadModels } from '../render/world.js';
import { voicePrefetch } from '../audio/sound.js';
import { LOAD_WEIGHTS, loadMeasure } from './progress.js';

const FIRST_LINES = [
  [
    'Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.',
    'We are starting the test drive. Please pull out when you are ready.',
  ],
  [
    'Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.',
    'Practice drive on the test route, with help. Pull out when you are ready.',
  ],
  [
    'Freies Fahren. Bitte fahren Sie los, ich sage die Richtung an.',
    'Free practice. Pull out when ready, I will give directions.',
  ],
  [
    'Vorführfahrt: Achte auf Blinker, Spiegel und Schulterblick.',
    'Demonstration: watch the indicators, mirror and shoulder checks.',
  ],
];

const paint = () =>
  new Promise((ok) => {
    requestAnimationFrame(() => setTimeout(ok, 0));
    setTimeout(ok, 100);
  });

const within = (promise, ms) => Promise.race([promise, new Promise((ok) => setTimeout(ok, ms))]);

function voiceDownload() {
  const state = { done: 0, total: 0, listen: null, finished: null };
  state.finished = voicePrefetch(FIRST_LINES, (done, total) => {
    Object.assign(state, { done, total });
    if (state.listen) state.listen(done, total);
  }).catch(() => {});
  return state;
}

async function models(report) {
  await within(new Promise((ok) => loadModels(ok, report)), 60000);
}

async function world(report) {
  await paint();
  init3D();
  await within(envTexturesReady(), 15000);
  report(1, 1);
}

async function shaders(report) {
  await paint();
  await within(warmUp(report), 20000);
}

async function audio(report, voice) {
  voice.listen = report;
  report(voice.done, voice.total);
  await within(voice.finished, 8000);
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
];

export async function preload(onProgress) {
  const begin = performance.now();
  const sum = Object.values(LOAD_WEIGHTS).reduce((total, weight) => total + weight, 0);
  const result = { ms: 0, sincePageStart: 0, stages: {}, failed: [] };
  const voice = voiceDownload();
  const download = performance.getEntriesByName('preload:download')[0];
  if (download) result.stages.download = Math.round(download.duration);
  let base = LOAD_WEIGHTS.download / sum;
  let shown = base;
  for (const [index, s] of STAGES.entries()) {
    const end = index === STAGES.length - 1 ? 1 : base + LOAD_WEIGHTS[s.stage] / sum;
    const last = { done: 0, total: 0 };
    const tell = (fraction) => {
      try {
        onProgress({ stage: s.stage, label: s.label, done: last.done, total: last.total, fraction });
      } catch (e) {}
    };
    const report = (done, total) => {
      if (result.stages[s.stage] !== undefined) return;
      Object.assign(last, { done, total });
      shown = Math.max(shown, base + (end - base) * (total > 0 ? Math.min(1, done / total) : 0));
      tell(shown);
    };
    const start = performance.now();
    report(0, 0);
    try {
      await s.run(report, voice);
    } catch (e) {
      result.failed.push(s.stage);
      console.warn('[preload] ' + s.stage, e);
    }
    base = shown = end;
    tell(end);
    result.stages[s.stage] = Math.round(performance.now() - start);
    loadMeasure(s.stage, start);
  }
  result.ms = Math.round(performance.now() - begin);
  result.sincePageStart = Math.round(performance.now());
  loadMeasure('total', begin);
  return result;
}
