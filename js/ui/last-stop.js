import { busOn } from '../core/events.js';
import { mapOf, mapVersion } from '../core/place-maps.js';
import { SIM } from '../core/state.js';
import { EX } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { packHere } from '../sim/place-spots.js';
import { placesIn } from './area-map.js';
import { whereIs } from './place-name.js';
import { saveOpt } from './settings.js';

const DEGREES = 180 / Math.PI;

const isMapOf = (cityId, pack) => placesIn(cityId).some((place) => mapOf(place) === pack);

export function lastStop(cityId, stops = SIM.opt.stops) {
  const stop = stops?.[cityId];
  const known = isMapOf(cityId, stop?.pack) && mapVersion(stop.pack) === stop.version;
  return stop && known && stop.at?.length === 3 && stop.at.every(Number.isFinite) ? stop : null;
}

export function rememberStop() {
  const pack = packHere();
  if (!pack || SIM.mode !== 'free' || !EX.roam) return;
  const city = whereIs(P.x, P.z)?.city;
  if (!city || !isMapOf(city, pack)) return;
  const at = [P.x, P.z, P.h * DEGREES].map(Math.round);
  SIM.opt.stops = { ...SIM.opt.stops, [city]: { pack, version: mapVersion(pack), at } };
  saveOpt();
}

export function bindLastStop() {
  busOn('pause', (on) => on && rememberStop());
  window.addEventListener('pagehide', rememberStop);
}
