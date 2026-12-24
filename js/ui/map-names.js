import { hyp } from '../core/util.js';
import { spoken, simple } from './city-search.js';

export const KIND_LINES = {
  test: ['Hier beginnt die Probeprüfung', 'The mock test starts here'],
  start: ['Ruhiger Start', 'Calm start'],
  last: ['Hier warst du zuletzt', 'You were here last'],
  place: ['Startort', 'Starting place'],
  district: ['Stadtteil', 'District'],
  station: ['Bahnhof', 'Station'],
  square: ['Platz', 'Square'],
  harbour: ['Hafen', 'Harbour'],
  hospital: ['Krankenhaus', 'Hospital'],
  stadium: ['Stadion', 'Stadium'],
  shopping: ['Einkaufszentrum', 'Shopping centre'],
  museum: ['Museum', 'Museum'],
  street: ['Straße', 'Street'],
};
const FIRST = ['station', 'square', 'harbour', 'hospital', 'stadium', 'shopping'];
const SECOND = ['station', 'hospital', 'shopping', 'harbour'];
const RAIL = /bahnhof/i;
const NOT_NAMED = ['motorway', 'ramp'];
const BIG = ['main', 'land'];
const FIT = { same: 0, start: 1, words: 2, inside: 3, kind: 4 };
const NEAR = { twin: 500, road: 250, street: 400, district: 1500 };
const INSIDE_FROM = 3;

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function withoutCity(name, cities) {
  for (const city of cities) {
    const own = escaped(city);
    const rest = name.replace(new RegExp(`^${own}(\\s*\\([^)]*\\)|\\s+am\\s+\\p{L}+)?[\\s-]+(?=[\\p{L}\\d])`, 'u'), '');
    if (rest !== name) return { rest, before: true };
    const short = name.replace(new RegExp(`\\s+${own}$`, 'u'), '');
    if (short !== name && /\s/.test(short)) return { rest: short, before: false };
  }
  return { rest: name, before: false };
}

export function shortName(name, kind, cities) {
  const { rest, before } = withoutCity(name.replace(/\s*(\([^)]*\)|\[[^\]]*\])$/u, ''), cities);
  if (kind !== 'station') return before ? name : rest;
  if (RAIL.test(rest)) return rest;
  return (before ? 'Bahnhof ' : 'Station ') + rest;
}

export function rankOf(kind, famous, name = '') {
  if (famous && FIRST.includes(kind) && (kind !== 'station' || RAIL.test(name))) return 1;
  return famous || SECOND.includes(kind) ? 2 : 3;
}

const idOf = (kind, name, x, z) => [kind, name, Math.round(x), Math.round(z)].join('|');
export const nameAt = (kind, name, x, z, rank = 1) => ({
  id: idOf(kind, name[0], x, z),
  kind,
  name,
  x,
  z,
  rank,
  keys: null,
});

const nearRoad = (roads, canStart, x, z) =>
  roads.some((road) => {
    const { bb, kind, poly } = road;
    return (
      !NOT_NAMED.includes(kind) &&
      x > bb[0] - NEAR.road &&
      x < bb[1] + NEAR.road &&
      z > bb[2] - NEAR.road &&
      z < bb[3] + NEAR.road &&
      poly.project(x, z).dist < NEAR.road &&
      canStart(road)
    );
  });

export function placeNames({ areas = [], landmarks = [] }, { shift, roads, cities, canStart = () => true }) {
  const all = [
    ...areas.map(([name, x, z]) => nameAt('district', [name, name], x + shift.x, z + shift.z, 1)),
    ...landmarks
      .map(([name, kind, x, z, famous]) => ({ text: shortName(name, kind, cities), kind, x, z, famous }))
      .toSorted((a, b) => b.famous - a.famous)
      .map(({ text, kind, x, z, famous }) =>
        nameAt(kind, [text, text], x + shift.x, z + shift.z, rankOf(kind, famous, text)),
      ),
  ];
  const kept = [];
  for (const one of all) {
    const twin = (other) =>
      other.kind === one.kind && other.name[0] === one.name[0] && hyp(other.x - one.x, other.z - one.z) < NEAR.twin;
    if (KIND_LINES[one.kind] && !kept.some(twin) && nearRoad(roads, canStart, one.x, one.z)) kept.push(one);
  }
  return kept;
}

const apart = (a, b) => hyp(Math.max(0, a[0] - b[1], b[0] - a[1]), Math.max(0, a[2] - b[3], b[2] - a[3])) > NEAR.street;

function inGroups(edges) {
  const groups = [];
  for (const edge of edges) {
    const near = groups.filter((group) => group.some((other) => !apart(edge.bb, other.bb)));
    const joined = [edge, ...near.flat()];
    for (const group of near) groups.splice(groups.indexOf(group), 1);
    groups.push(joined);
  }
  return groups;
}

function streetOf(name, edges) {
  const sorted = edges.toSorted((a, b) => b.len - a.len);
  const len = sorted.reduce((sum, edge) => sum + edge.len, 0);
  const bigLen = sorted.reduce((sum, edge) => sum + (BIG.includes(edge.kind) ? edge.len : 0), 0);
  const middles = sorted.map((edge) => edge.poly.at(edge.len / 2));
  const [cx, cz] = [0, 1].map((i) => middles.reduce((sum, q) => sum + (i ? q.z : q.x), 0) / middles.length);
  const middle = middles.reduce((best, q) => (hyp(q.x - cx, q.z - cz) < hyp(best.x - cx, best.z - cz) ? q : best));
  const big = bigLen > len / 2;
  return { ...nameAt('street', [name, name], middle.x, middle.z, big ? 2 : 3), big, len, edges: sorted };
}

export function streetNames(roads) {
  const byName = new Map();
  for (const edge of roads) {
    if (!edge.street || NOT_NAMED.includes(edge.kind)) continue;
    if (!byName.has(edge.street)) byName.set(edge.street, []);
    byName.get(edge.street).push(edge);
  }
  return [...byName]
    .flatMap(([name, edges]) => inGroups(edges).map((group) => streetOf(name, group)))
    .toSorted((a, b) => Number(b.big) - Number(a.big) || b.len - a.len);
}

export function streetOfSpot(streets, name, x, z) {
  const away = ({ edges }) => Math.min(...edges.map((edge) => edge.poly.project(x, z).dist));
  return streets
    .filter((street) => street.name[0] === name)
    .map((street) => ({ street, away: away(street) }))
    .toSorted((a, b) => a.away - b.away)[0]?.street;
}

export function linesOf(one, names) {
  const [de, en] = KIND_LINES[one.kind];
  if (['district', 'test'].includes(one.kind)) return [de, en];
  const way = ({ x, z }) => hyp(x - one.x, z - one.z);
  const [part] = names.filter((other) => other.kind === 'district').toSorted((a, b) => way(a) - way(b));
  if (!part || way(part) > NEAR.district || part.name[0] === one.name[0]) return [de, en];
  return [`${de} nahe ${part.name[0]}`, `${en} near ${part.name[1]}`];
}

const FOLDS = [simple, spoken];
const wordsOf = (text) =>
  text
    .replace(/stra(ss|ß)e/g, 'str')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const keyOf = (text) =>
  FOLDS.map((fold) => {
    const words = wordsOf(fold(text.normalize('NFC').toLowerCase()));
    return { words, all: words.join(' '), whole: words.join('') };
  });

function keysOf(one) {
  one.keys ||= {
    name: one.name.flatMap(keyOf),
    kind: one.kind === 'street' ? [] : KIND_LINES[one.kind].flatMap(keyOf).flatMap(({ words }) => words),
  };
  return one.keys;
}

function fitOf(one, asked) {
  const keys = keysOf(one);
  let best = Infinity;
  for (const { words, all, whole } of asked)
    for (const key of keys.name) {
      if (key.whole === whole) return FIT.same;
      if (key.all.startsWith(all) || key.whole.startsWith(whole)) best = Math.min(best, FIT.start);
      else if (words.every((word) => key.words.some((own) => own.startsWith(word)))) best = Math.min(best, FIT.words);
      else if (whole.length >= INSIDE_FROM && key.whole.includes(whole)) best = Math.min(best, FIT.inside);
      else if (whole.length >= INSIDE_FROM && keys.kind.some((word) => word.startsWith(whole)))
        best = Math.min(best, FIT.kind);
    }
  return best;
}

export function findNames(query, names) {
  const asked = keyOf(query).filter(({ words }) => words.length);
  if (!asked.length) return [];
  return names
    .map((one, order) => ({ one, order, fit: fitOf(one, asked) }))
    .filter(({ fit }) => fit < Infinity)
    .toSorted((a, b) => a.fit - b.fit || a.one.rank - b.one.rank || a.order - b.order)
    .map(({ one }) => one);
}
