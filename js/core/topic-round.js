import { mulberry32 } from './util.js';

const ROUND = { places: 5, short: 4, seconds: 300, sites: 3 };
const LONG_S = 150;
const PAUSE_S = 25;
const SAMPLES = 8;
const DRIVEN_LAST_TIME = 1.5;

const sitesOf = (places) => new Set(places.map(({ site }) => site)).size;
export const enoughPlaces = (places) => sitesOf(places) >= ROUND.sites;

const roundSize = (places) => Math.max(2, Math.min(ROUND.places, sitesOf(places) - 1));

function shuffled(places, random) {
  const list = places.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function chooseRound(places, random, last = []) {
  const waiting = shuffled(places, random);
  const chosen = [];
  const size = roundSize(places);
  const isLong = ({ secs }) => secs > LONG_S;
  const cost = (place) =>
    chosen.filter(({ kind }) => kind === place.kind).length + (last.includes(place.id) ? DRIVEN_LAST_TIME : 0);
  const total = () => chosen.reduce((sum, { secs }) => sum + secs, 0);
  while (chosen.length < size && !(chosen.length >= ROUND.short && total() >= ROUND.seconds)) {
    const open = waiting.filter(
      (place) => !chosen.some(({ site }) => site === place.site) && !(isLong(place) && chosen.some(isLong)),
    );
    if (!open.length) break;
    chosen.push(open.reduce((best, place) => (cost(place) < cost(best) ? place : best)));
  }
  const again = last.length === chosen.length && chosen.every(({ id }) => last.includes(id));
  const other = again && waiting.find((place) => !chosen.some(({ site }) => site === place.site));
  if (other) chosen[chosen.length - 1] = other;
  return [...chosen.filter((place) => !isLong(place)), ...chosen.filter(isLong)];
}

export function minutesFor(places) {
  let seconds = 0;
  for (let seed = 1; seed <= SAMPLES; seed++)
    for (const { secs } of chooseRound(places, mulberry32(seed))) seconds += secs + PAUSE_S;
  return Math.max(1, Math.round(seconds / SAMPLES / 60));
}

export function roundResult(results) {
  const good = results.filter(({ state }) => state === 'done').length;
  return { good, of: results.length };
}
