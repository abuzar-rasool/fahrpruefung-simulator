import { OTHER_NAMES, STATES } from '../data/town-names.js';

const SPOKEN = { ä: 'ae', ö: 'oe', ü: 'ue' };
const LETTERS = { ß: 'ss', ł: 'l', ø: 'o', đ: 'd' };
const SMALL_WORDS = new Set('a am an auf b bei d dem den der die i im in ob v vor'.split(' '));
const TITLES = new Set(['stadt', 'hansestadt', 'lutherstadt', 'landeshauptstadt', 'universitatsstadt']);
const WRITTEN_OUT = {
  sankt: 'st',
  bay: 'bayern',
  erzgeb: 'erzgebirge',
  hann: 'hannoversch',
  oldb: 'oldenburg',
  ofr: 'oberfranken',
  opf: 'oberpfalz',
  rhld: 'rheinland',
  sa: 'sachsen',
  thur: 'thuringer',
  ufr: 'unterfranken',
  vogtl: 'vogtland',
  westf: 'westfalen',
};
const FIT = { same: 0, start: 1, words: 2 };
const FOREIGN = 0.5;
const KM = 111.2;

export const simple = (text) =>
  text
    .replace(/[ßłøđ]/g, (letter) => LETTERS[letter])
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
export const spoken = (text) => simple(text.replace(/[äöü]/g, (letter) => SPOKEN[letter]));
const parts = (text) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const isSmall = (word) => SMALL_WORDS.has(word) || TITLES.has(word);

function mainWords(words) {
  const kept = words.filter((word) => !isSmall(word));
  return (kept.length ? kept : words).map((word) => WRITTEN_OUT[word] || word);
}

function keyOf(text, fold) {
  const lower = text.normalize('NFC').toLowerCase();
  const words = mainWords(parts(fold(lower)));
  return { words, short: mainWords(parts(fold(lower.replace(/[(/].*/, '')))).join(' '), long: words.join(' ') };
}

export const searchKeys = (names) => names.flatMap((name) => [keyOf(name, simple), keyOf(name, spoken)]);

function fitOf({ words, short, long }, asked) {
  const text = asked.join(' ');
  if (text === short || text === long) return FIT.same;
  if (long.startsWith(text)) return FIT.start;
  return asked.every((word) => words.some((own) => own.startsWith(word))) ? FIT.words : Infinity;
}

const bestFit = (keys, asked) => Math.min(...keys.map((key) => Math.min(...asked.map((words) => fitOf(key, words)))));

const askedWords = (query) => {
  const lower = query.normalize('NFC').toLowerCase();
  return [simple, spoken].map((fold) => mainWords(parts(fold(lower)))).filter((words) => words.length);
};

export function readTowns(text) {
  const lines = text.split('\n').map((line) => line.split('|'));
  const count = new Map();
  for (const [name] of lines) count.set(name, (count.get(name) || 0) + 1);
  return lines.map(([name, state, lat, lon], rank) => ({
    name,
    state: Number(state),
    at: [Number(lat), Number(lon)],
    rank,
    twice: count.get(name) > 1,
    keys: searchKeys([name]),
    otherKeys: searchKeys(OTHER_NAMES[name] || []),
  }));
}

export const officialName = ({ name, state, twice }) => (twice ? `${name}, ${STATES[state][0]}` : name);
export const townLabel = ({ name, state, twice }) => STATES[state].map((land) => (twice ? `${name}, ${land}` : name));

export function inOrder(cities, lastId = '') {
  const last = ({ id }) => Number(id === lastId);
  return cities.toSorted((a, b) => last(b) - last(a) || a.de.localeCompare(b.de, 'de'));
}

export const isBlank = (query) => !query.trim();

export function findCities(query, { cities, towns = [], played = {} }) {
  const asked = askedWords(query);
  if (!asked.length) return [];
  const known = new Set(cities.map(({ de }) => de));
  const fit = (keys, otherKeys) => Math.min(bestFit(keys, asked), bestFit(otherKeys, asked) + FOREIGN);
  const open = cities.map((city) => ({
    city,
    fit: fit(searchKeys([city.de, city.en, city.shortDe, city.shortEn]), searchKeys(OTHER_NAMES[city.de] || [])),
    rank: -1,
  }));
  const others = towns
    .filter(({ name }) => !known.has(name))
    .map((town) => ({
      ...(played[town.name] ? { more: played[town.name], town } : { town }),
      fit: fit(town.keys, town.otherKeys),
      rank: town.rank,
    }));
  return [...open, ...others].filter((hit) => hit.fit < Infinity).sort((a, b) => a.fit - b.fit || a.rank - b.rank);
}

export function kmBetween([latA, lonA], [latB, lonB]) {
  const middle = (((latA + latB) / 2) * Math.PI) / 180;
  return Math.hypot(latA - latB, (lonA - lonB) * Math.cos(middle)) * KM;
}

export function nearestCity(at, cities) {
  return cities.reduce((best, city) => (kmBetween(at, city.at) < kmBetween(at, best.at) ? city : best));
}
