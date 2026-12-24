import { KIND } from '../js/render/house-age.js';
import { placesIn } from '../js/render/house-places.js';
import { rings } from './build_city.js';

const STATELY = /^(palace|castle|monastery|convent|abbey|manor|basilica|city_gate)$/;
const WORSHIP = /^(church|chapel|cathedral)$/;
const NO_HOUSE =
  /^(ruins|district|park|memorial|monument|tomb|bunker|archaeological_site|citywalls|bridge|boundary_stone|wayside_.*|hollow_way|no)$/;
const PLAIN =
  /^(apartments|house|detached|semidetached_house|terrace|residential|dwelling_house|bungalow|farm|garages?|carport|shed|hut|roof|barn|farm_auxiliary|stable|service|greenhouse|glasshouse|industrial|warehouse|manufacture|transportation|parking|bridge|silo)$/;
const SITE = 20000;
const NEW = 1919;

const LISTED = '["heritage"]["heritage"!="no"]';
export const OLD_BUILDINGS = [
  '["building"~"^(church|chapel|cathedral|palace|castle|monastery|convent|abbey|manor|basilica|city_gate)$"]',
  '["building"]["amenity"="place_of_worship"]["religion"="christian"]',
  '["building"]["start_date"]',
  '["building"]["roof:material"]',
  '["historic"~"^(yes|building|palace|castle|monastery|convent|abbey|manor|city_gate|church)$"]',
  LISTED,
  '["castle_type"]',
  '["amenity"="monastery"]',
].map((filter) => 'wr' + filter + ';');

export function yearOf(text = '') {
  const century = /C(\d\d?)/.exec(text);
  if (century) return century[1] * 100 - 50;
  return Number(/\d{4}/.exec(text)?.[0] || 0);
}

const yearIsNew = (tags) => yearOf(tags.start_date) >= NEW;

function isOld(tags) {
  const year = yearOf(tags.start_date);
  if (year) return year < NEW;
  return !!(tags.historic && !NO_HOUSE.test(tags.historic)) || !!(tags.heritage && tags.heritage !== 'no');
}

const roofText = (tags) => `${tags['roof:material'] || ''} ${tags['roof:colour'] || ''}`.toLowerCase();

function roofOf(tags) {
  const text = roofText(tags);
  if (/copper|green|#[0-9a-c][0-9a-f]?[a-f]/.test(text) && !/slate|schiefer/.test(text)) return 'copper';
  if (/tile|red|brown|maroon/.test(text)) return 'tiled';
  return /slate|schiefer|gr[ae]y|black/.test(text) ? 'slate' : null;
}

const CHURCH = { slate: KIND.church, copper: KIND.copper, tiled: KIND.tiled };
const PALACE = { slate: KIND.palace, copper: KIND.palaceCopper, tiled: KIND.palaceTiled };

export function churchKind(tags) {
  if (!tags.building && !tags['building:part']) return 0;
  const christian = tags.amenity === 'place_of_worship' && tags.religion === 'christian';
  if (!WORSHIP.test(tags.building || '') && !christian) return 0;
  return CHURCH[roofOf(tags) || 'slate'];
}

const isStately = ({ building, historic, castle_type: castle, amenity }) =>
  STATELY.test(building) || STATELY.test(historic) || !!castle || amenity === 'monastery';

export function oldKind(tags, { site = null, usualRoof = 'slate' } = {}) {
  const church = churchKind(tags);
  if (church) return church;
  if (yearIsNew(tags)) return 0;
  const old = !!site || isOld(tags);
  const stately =
    isStately(tags) || (site && isStately(site)) || (old && (tags.amenity === 'townhall' || tags.tourism === 'museum'));
  if (stately && !PLAIN.test(tags.building)) return PALACE[roofOf(tags) || usualRoof];
  return old ? KIND.old : 0;
}

export function usualRoof(elements) {
  const most = (list, least) => {
    const count = {};
    for (const { tags } of list) {
      const roof = tags['roof:material'] && roofOf(tags);
      if (roof) count[roof] = (count[roof] || 0) + 1;
    }
    const [best] = Object.entries(count).sort((a, b) => b[1] - a[1]);
    return best && best[1] >= least ? best[0] : null;
  };
  const houses = elements.filter(({ tags }) => tags?.building);
  return (
    most(
      houses.filter(({ tags }) => isOld(tags)),
      3,
    ) ||
    most(houses, 10) ||
    'slate'
  );
}

const areaOf = (ring) => {
  let sum = 0;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    sum += ax * bz - bx * az;
  });
  return Math.abs(sum / 2);
};

const middle = ({ ring }) => {
  const at = (k) => ring.map((p) => p[k]);
  const half = (list) => (Math.min(...list) + Math.max(...list)) / 2;
  return [half(at(0)), half(at(1))];
};

export function oldPlaces(elements, to) {
  const roof = usualRoof(elements);
  const outlines = [];
  for (const el of elements) {
    if (el.type === 'node' || !el.tags) continue;
    const shapes = el.geometry ? [el.geometry.map((p) => to(p.lat, p.lon))] : el.members ? rings(el, to) : [];
    for (const shape of shapes) {
      const ring = shape.map((p) => [p.x, p.z]);
      if (ring.length > 3) outlines.push({ tags: el.tags, ring, area: areaOf(ring) });
    }
  }
  const house = ({ tags }) => tags.building || tags['building:part'];
  const sites = outlines.filter(
    (o) => !house(o) && o.area <= SITE && !yearIsNew(o.tags) && (isOld(o.tags) || isStately(o.tags)),
  );
  const listed = placesIn(sites);
  const houses = outlines
    .filter(house)
    .map((o) => ({ ...o, kind: oldKind(o.tags, { site: listed(...middle(o))?.tags, usualRoof: roof }) }));
  const grounds = sites
    .filter(({ tags }) => !NO_HOUSE.test(tags.historic || ''))
    .map((o) => ({ ...o, site: true, kind: oldKind(o.tags, { usualRoof: roof }) }));
  return [...houses, ...grounds].sort((a, b) => !!a.site - !!b.site || a.area - b.area);
}

export function usefulPlaces(places) {
  const onSite = placesIn(places.filter(({ site, kind }) => site && kind));
  return places.filter((place) => place.kind || (!place.site && onSite(...middle(place))));
}
