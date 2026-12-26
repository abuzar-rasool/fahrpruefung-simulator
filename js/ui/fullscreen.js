import { $$ } from './dom.js';

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape');
    }
  } catch {}
}

export function bindFullscreen() {
  const buttons = $$('[data-fullscreen]');
  const show = () => {
    const on = !!document.fullscreenElement;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(on));
      button.querySelector('use').setAttribute('href', on ? '#i-fullscreen-exit' : '#i-fullscreen');
    }
  };
  for (const button of buttons) {
    button.hidden = !document.fullscreenEnabled;
    button.addEventListener('click', toggleFullscreen);
  }
  document.addEventListener('fullscreenchange', show);
}
