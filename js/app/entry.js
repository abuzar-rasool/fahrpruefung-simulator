import './hidden-time.js';
import { LOAD_WEIGHTS, loadFail, loadMeasure, loadProgress } from './progress.js';

const MAIN_CHUNK = '__MAIN_CHUNK__';
const LABEL = { de: 'Das Spiel wird heruntergeladen', en: 'Downloading the game' };
let failure = 'download';
performance.setResourceTimingBufferSize(1000);
const SHARE = LOAD_WEIGHTS.download / Object.values(LOAD_WEIGHTS).reduce((total, weight) => total + weight, 0);

function tell(done, total) {
  const fraction = total > 0 ? SHARE * Math.min(1, done / total) : 0;
  loadProgress({ stage: 'download', label: LABEL, done, total, fraction });
}

function stalled(state) {
  return new Promise((ok) => {
    const watch = () => {
      if (state.finished || performance.now() - state.lastByte > 15000) ok(state);
      else setTimeout(watch, 1000);
    };
    watch();
  });
}

async function download(files) {
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  const state = { done: 0, lastByte: performance.now(), finished: false };
  const stream = async (file) => {
    const response = await fetch(new URL(file.url, import.meta.url));
    if (!response.ok || !response.body) throw new Error(response.status + ' ' + file.url);
    const reader = response.body.getReader();
    for (;;) {
      const part = await reader.read();
      if (part.done) return;
      state.done += part.value.length;
      state.lastByte = performance.now();
      tell(state.done, total);
    }
  };
  tell(0, total);
  const all = Promise.allSettled(files.map(stream)).then((results) => {
    if (results.every((result) => result.status === 'fulfilled')) failure = 'game';
  });
  await Promise.race([all, stalled(state)]);
  state.finished = true;
  return total;
}

async function start() {
  const begin = performance.now();
  const files = MAIN_CHUNK.split(',')
    .map((entry) => entry.split('|'))
    .filter(([, bytes]) => Number(bytes) > 0)
    .map(([url, bytes]) => ({ url, bytes: Number(bytes) }));
  const total = files.length ? await download(files) : 0;
  loadMeasure('download', begin);
  loadProgress({ stage: 'download', label: LABEL, done: total, total, fraction: total ? SHARE : 0 });
  await import('./main.js');
}

if (!document.documentElement.classList.contains('boot-away'))
  start().catch((error) => {
    console.error('Loading failed', error);
    loadFail(failure);
  });
