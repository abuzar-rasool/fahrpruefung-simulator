import { MAP, realTown } from '../core/map.js';
import { SIM } from '../core/state.js';
import { partOfTown } from '../core/whereabouts.js';
import { CITY_BY_ID } from '../data/cities.js';
import { PLACE_CITY_BY_ID } from '../data/places.js';
import { EX } from '../sim/examiner.js';
import { INTRO } from '../sim/intro-run.js';
import { P } from '../sim/player.js';
import { $, tx } from './dom.js';

const SETTLE_S = 1.5;
const SHOW_S = 3;

export const placeWatch = () => ({ city: '', part: '', next: '', since: 0, t: 0, until: 0 });

export function placeChange(watch, { city, part }, t) {
  if (t < watch.t) Object.assign(watch, placeWatch());
  watch.t = t;
  if (part == null) return null;
  const next = city + '|' + part;
  if (next !== watch.next) Object.assign(watch, { next, since: t });
  const first = !watch.city;
  if (!first && t - watch.since < SETTLE_S) return null;
  const newCity = city !== watch.city;
  const newPart = part !== watch.part && !!part;
  Object.assign(watch, { city, part: part || (newCity ? '' : watch.part) });
  if (first || !(newCity || newPart)) return null;
  watch.until = t + SHOW_S;
  return newCity ? { main: 'city', city, part } : { main: 'part', city, part };
}

function encloses(ring, x, z) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
}

export function cityAndPart(town, homeCity, x, z) {
  const areas = town?.areas || [];
  const part = partOfTown(areas, x, z);
  const own = part && areas.find(([name]) => name === part)?.[3];
  const around = town?.cities?.find(({ outline }) => outline.filter((ring) => encloses(ring, x, z)).length % 2);
  return { city: own || around?.id || homeCity, part };
}

export function whereIs(x, z) {
  const world = MAP.world?.manifest;
  const home = world ? MAP.world.graph.city : MAP.city && CITY_BY_ID[MAP.town]?.city;
  if (!PLACE_CITY_BY_ID[home]) return null;
  return cityAndPart(world || realTown(), home, x, z);
}

const WATCH = placeWatch();

function textOf({ main, city, part }) {
  const { de, en } = PLACE_CITY_BY_ID[city];
  const name = tx(de, en);
  return main === 'city' ? [name, part] : [part, name];
}

export function placeNameUpdate() {
  const box = $('placeName');
  const where = whereIs(P.x, P.z);
  if (!where || SIM.mode === 'demo' || INTRO.now) {
    box.hidden = true;
    return;
  }
  const change = placeChange(WATCH, where, EX.t);
  if (change) [$('placeMain').textContent, $('placeSub').textContent] = textOf(change);
  const shown = EX.t < WATCH.until;
  if (box.hidden === shown) box.hidden = !shown;
}
