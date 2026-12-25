import { busEmit } from '../core/events.js';

export const LOAD_WEIGHTS = { download: 40, models: 10, world: 36, shaders: 8, audio: 2, street: 10 };

export function loadProgress(progress) {
  busEmit('loadProgress', progress);
  window.dispatchEvent(new CustomEvent('glowlane:load', { detail: progress }));
}

export function loadDone(result) {
  document.documentElement.dataset.boot = 'ready';
  busEmit('loaded', result);
  window.dispatchEvent(new CustomEvent('glowlane:ready', { detail: result }));
}

export function loadFail(reason) {
  busEmit('loadFailed', reason);
  window.dispatchEvent(new CustomEvent('glowlane:fail', { detail: { reason } }));
}

export function loadMeasure(stage, start) {
  try {
    performance.measure('preload:' + stage, { start });
  } catch (e) {}
}
