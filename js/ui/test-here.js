import { busEmit } from '../core/events.js';
import { SIM } from '../core/state.js';
import { testStartHere } from '../sim/place-spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { APP } from './actions.js';
import { rememberStop } from './last-stop.js';
import { keepFreshSeed, rememberPlace } from './seedui.js';

export function testFromHere() {
  const start = SIM.state === 'drive' && testStartHere();
  if (!start) return false;
  uiSfx('confirm');
  rememberStop();
  SIM.freeSpot = null;
  rememberPlace(start.place.id);
  keepFreshSeed();
  busEmit('modeSelected', 'exam');
  APP.startDrive('exam');
  return true;
}
