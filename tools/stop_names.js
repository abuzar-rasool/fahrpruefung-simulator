import { hyp } from '../js/core/util.js';
import { SHARED } from './city_sources.js';

const NEAR_BORDER = 2000;
const AROUND = 0.03;
const LAT_METRES = 110540;
const LON_METRES = 111320;
const SMALL = /^\p{Ll}/u;
const DIRECTION = /^(nord|süd|ost|west|mitte|[\W\d_]*)$/iu;
const NO_TOWN = /^(s|u|st)$/i;

export const municipalityUrl = ({ s, w, n, e }) =>
  SHARED.borders +
  '?service=WFS&version=2.0.0&request=GetFeature' +
  '&typeNames=vg250:vg250_gem&outputFormat=application/json&srsName=EPSG:4326' +
  `&bbox=${[w - AROUND, s - AROUND, e + AROUND, n + AROUND].map((v) => v.toFixed(5)).join(',')},EPSG:4326`;

export function municipalitiesOf({ features, numberMatched }) {
  if (!features?.length || numberMatched !== features.length) throw new Error('Incomplete list of municipalities');
  return features.map(({ properties, geometry }) => {
    const rings = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flat();
    const lons = rings.flatMap((ring) => ring.map(([lon]) => lon));
    const lats = rings.flatMap((ring) => ring.map(([, lat]) => lat));
    const range = (list) => list.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    return { ...namePattern(properties.gen), name: properties.gen, rings, lon: range(lons), lat: range(lats) };
  });
}

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shortened = (word) =>
  [...word]
    .slice(1)
    .reduceRight((rest, letter) => `(?:${literal(letter)}${rest})?`, '')
    .replace(/^/, literal(word[0]));

function namePattern(official) {
  const words = official.split(/[ .()]+/).filter(Boolean);
  const from = words.findIndex((word, k) => k && (SMALL.test(word) || official.includes('(' + word)));
  const own = from < 0 ? words : words.slice(0, from);
  const tail = from < 0 ? [] : words.slice(from);
  const small = tail.filter((word) => SMALL.test(word)).map((word) => `(?:${shortened(word)}[. ]*)?`);
  const big = tail.filter((word) => !SMALL.test(word)).map(shortened);
  const more = big.length ? `(?: ?\\(?${small.join('')}${big.join('[. ]*')}(?![\\p{L}\\d])\\.?\\)?)?` : '';
  return { own: own.join(' '), more };
}

function insideOrNear({ rings, lat: [s, n], lon: [w, e] }, lat, lon) {
  const across = Math.cos((lat * Math.PI) / 180) * LON_METRES;
  if ((s - lat) * LAT_METRES > NEAR_BORDER || (lat - n) * LAT_METRES > NEAR_BORDER) return null;
  if ((w - lon) * across > NEAR_BORDER || (lon - e) * across > NEAR_BORDER) return null;
  let inside = false;
  let nearest = Infinity;
  for (const ring of rings)
    for (let k = 1; k < ring.length; k++) {
      const [ax, ay] = [(ring[k - 1][0] - lon) * across, (ring[k - 1][1] - lat) * LAT_METRES];
      const [bx, by] = [(ring[k][0] - lon) * across, (ring[k][1] - lat) * LAT_METRES];
      if (ay > 0 !== by > 0 && ax + ((bx - ax) * ay) / (ay - by) > 0) inside = !inside;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      nearest = Math.min(nearest, hyp(ax + dx * t, ay + dy * t));
    }
  if (inside) return 0;
  return nearest <= NEAR_BORDER ? nearest : null;
}

export const municipalitiesAt = (municipalities, { lat, lon }) =>
  municipalities
    .map((place) => ({ place, dist: insideOrNear(place, lat, lon) }))
    .filter(({ dist }) => dist != null)
    .sort((p, q) => p.dist - q.dist)
    .map(({ place }) => place);

function abbreviates(token, name) {
  const [first, ...rest] = [...token.toLowerCase()];
  const letters = [...name.toLowerCase()];
  if (NO_TOWN.test(token) || first !== letters[0]) return false;
  let at = 0;
  return rest.every((letter) => (at = letters.indexOf(letter, at + 1)) > 0);
}

const plain = (text) =>
  text
    .replace(/ *(\(Bst\.|->|\|| Mast ).*$/, '')
    .replace(/(S|s)tr\.?(?=$|[ /])/g, (_, s) => s + 'traße')
    .trim();

const useful = (rest) => !DIRECTION.test(rest) && /^[^(].*\p{L}{2}/u.test(rest);

function districtLength(rest, own) {
  const [first, second] = rest.split(' ');
  return second && (first === own || first.endsWith('erer')) ? first.length + second.length + 1 : first.length;
}

function withoutPlace(text, { own, more, name }) {
  const front = new RegExp(`^${literal(own)}${more}(?=[-, ])`, 'u').exec(text)?.[0];
  const [short] = /^\p{Lu}\p{L}{0,2}(?=[-, ])/u.exec(text) || [];
  const place = front || (short && abbreviates(short, name) ? short : null);
  if (!place) return null;
  let rest = text.slice(place.length);
  const isWord = !front && /[aeiouäöü]/iu.test(place) && place !== place.toUpperCase();
  if (isWord && rest.startsWith(' ')) return null;
  if (rest.startsWith('-')) {
    const comma = rest.indexOf(', ');
    rest = rest.slice(comma > 0 ? comma : 1 + districtLength(rest.slice(1), own)).replace(/^ \([^)]*\)/, '');
  }
  rest = rest.replace(/^( Bh?f\.?)?,? */, '');
  const cut = text.slice(0, text.length - rest.length);
  return rest.startsWith(cut) ? rest.slice(cut.length) : rest;
}

export function stopName(text, places = []) {
  const whole = plain(text);
  for (const place of places) {
    const rest = withoutPlace(whole, place);
    if (rest && useful(rest)) return rest;
  }
  return whole;
}
