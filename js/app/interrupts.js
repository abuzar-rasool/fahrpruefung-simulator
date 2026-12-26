import { SIM } from '../core/state.js';
import { EX } from '../sim/examiner.js';
import { uiAudioSleep } from '../audio/uisfx.js';
import { togglePause } from '../ui/menu.js';
import { touchOn } from './touch.js';

function interruptDrive() {
  if (SIM.state === 'drive' && EX.phase !== 'done') togglePause();
}

export function bindInterrupts() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) interruptDrive();
    uiAudioSleep(document.hidden);
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) interruptDrive();
  });
  window.matchMedia('(orientation: portrait)').addEventListener('change', (ev) => {
    if (ev.matches && touchOn()) interruptDrive();
  });
}
