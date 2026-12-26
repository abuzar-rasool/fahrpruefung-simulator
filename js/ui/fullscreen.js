import { SIM } from '../core/state.js';
import { $$ } from './dom.js';
import { saveOpt } from './settings.js';

const isFull = () => !!document.fullscreenElement;

async function enterFullscreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch {}
}

export function fullscreenForDrive() {
  if (SIM.opt.fullscreen && !isFull()) enterFullscreen();
}

export function bindFullscreen() {
  const buttons = $$('[data-fullscreen]');
  for (const button of buttons) {
    button.hidden = !document.fullscreenEnabled;
    button.addEventListener('click', () => (isFull() ? document.exitFullscreen() : enterFullscreen()));
  }
  document.addEventListener('fullscreenchange', () => {
    SIM.opt.fullscreen = isFull();
    saveOpt();
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(isFull()));
      button.querySelector('use').setAttribute('href', isFull() ? '#i-fullscreen-exit' : '#i-fullscreen');
    }
  });
}
