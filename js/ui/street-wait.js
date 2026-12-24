import { busOn } from '../core/events.js';
import { STREET } from '../render/street-parts.js';
import { uiSfx } from '../audio/uisfx.js';
import { $, bi } from './dom.js';

export const STREET_LABEL = {
  de: 'Die Straße wird fertig geladen',
  en: 'Loading the rest of the street',
};
const FADE_MS = 650;
const root = document.documentElement;
let next = null;

function paint() {
  const { done, total } = STREET.state;
  if (next) $('bootFill').style.transform = `scaleX(${(done / total).toFixed(3)})`;
}

function cover() {
  const boot = $('boot');
  root.classList.add('booting', 'boot-pic');
  root.classList.remove('boot-ready');
  $('bootSay').innerHTML = bi(STREET_LABEL.de, STREET_LABEL.en);
  boot.classList.remove('out');
  boot.hidden = false;
  boot.focus();
}

function uncover() {
  const boot = $('boot');
  boot.classList.add('out');
  root.classList.remove('booting');
  setTimeout(() => {
    if (!root.classList.contains('booting')) boot.hidden = true;
  }, FADE_MS);
  uiSfx('reveal');
}

export function whenStreetComplete(run) {
  if (STREET.state.whole) return run();
  const covered = !!next;
  next = run;
  if (!covered) cover();
  paint();
}

export function bindStreetWait() {
  const show = () => root.classList.remove('street-coming');
  busOn('bootDone', ({ skip }) => {
    if (skip || STREET.state.whole) return;
    $('curtain').classList.add('withPlace');
    root.classList.add('street-coming');
  });
  busOn('streetShown', show);
  busOn('driveStart', show);
  busOn('streetPart', () => {
    paint();
    if (!STREET.state.whole) return;
    root.dataset.street = 'complete';
    if (!next) return;
    const run = next;
    next = null;
    run();
    uncover();
  });
}
