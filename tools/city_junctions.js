import { MAP } from '../js/core/map.js';
import { junctionSpots } from '../js/sim/spots.js';
import { patternOf } from '../js/ui/hotspots.js';
import { passesTheTests, provesItself } from '../test/helpers/junctions.js';
import { slug } from './new_city.js';

const WANTED = { kinds: 5, least: 4, tries: 12 };
const APART = 60;
const MOVED = 80;
const SAME = 12;

const pairs = (goes, others, more = []) =>
  [0, ...more].flatMap((extra) =>
    goes.flatMap((go) => others.map((other) => ({ go, other, ...(extra ? { more: extra } : {}) }))),
  );
const CROSSING = pairs(['straight', 'left', 'right'], ['left', 'right'], [1]);

export const KINDS = {
  crossingBike: {
    ways: CROSSING,
    lines: [
      ['Schau links und rechts nach Rädern.', 'Look left and right for bikes.'],
      ['Schau, wer Vorfahrt hat, und achte auf Räder.', 'See who has priority and watch for bikes.'],
    ],
  },
  crossingLight: {
    ways: CROSSING,
    lines: [
      ['Schau auch bei Grün nach links und rechts.', 'Look left and right, even when your light is green.'],
      ['Schau vor dem Losfahren in beide Richtungen.', 'Look both ways before you move off.'],
    ],
  },
  crossing: {
    ways: CROSSING,
    lines: [
      ['Schau früh, wer Vorfahrt hat.', 'Look early to see who has priority.'],
      ['Fahr langsam heran und schau in beide Richtungen.', 'Come up slowly and look both ways.'],
    ],
  },
  turningBike: {
    ways: pairs(['right'], ['beside']),
    lines: [
      ['Beim Abbiegen: Achte auf Räder neben dir.', 'When you turn, watch for bikes beside you.'],
      [
        'Beim Abbiegen: erst Schulterblick, dann langsam fahren.',
        'When you turn, check your shoulder first, then go slowly.',
      ],
    ],
  },
  turningFoot: {
    ways: pairs(['right', 'left'], ['crossing'], [1]),
    lines: [
      ['Beim Abbiegen: Lass Menschen zu Fuß zuerst über die Straße.', 'When you turn, let people on foot cross first.'],
      ['Beim Abbiegen: Schau, ob jemand über die Straße geht.', 'When you turn, look for people who cross the street.'],
    ],
  },
  turning: {
    ways: pairs(['left'], ['oncoming'], [1]),
    lines: [
      [
        'Beim Abbiegen: Warte auf eine große Lücke im Gegenverkehr.',
        'When you turn, wait for a big gap in the oncoming traffic.',
      ],
      ['Beim Abbiegen: Lass den Gegenverkehr zuerst fahren.', 'When you turn, let the oncoming traffic go first.'],
    ],
  },
  following: {
    ways: pairs(['straight', 'right', 'left'], ['ahead']),
    lines: [
      ['Halte genug Abstand zum Auto vor dir.', 'Keep enough distance to the car in front.'],
      [
        'Halte Abstand: Das Auto vor dir kann plötzlich bremsen.',
        'Keep your distance: the car in front can brake suddenly.',
      ],
    ],
  },
  pedestrian: {
    ways: pairs(['straight'], ['right', 'left']),
    lines: [
      ['Achte auf Menschen, die über die Straße gehen.', 'Watch for people crossing the street.'],
      ['Achte auf Menschen zu Fuß und brems früh.', 'Watch for people on foot and brake early.'],
    ],
  },
};

function proves(hazards, junction, proof = provesItself) {
  const spotOf = (visit) => {
    const [spot] = junctionSpots(MAP, hazards, [junction], () => visit);
    const parts = junction.name.split(' / ');
    if (!spot || !parts.includes(MAP.edges[spot.edgeId].street)) throw new Error('no run-up on this street');
    return spot;
  };
  try {
    proof(spotOf);
    return true;
  } catch {
    return false;
  }
}

const streetsAt = (hazard) => [
  ...new Set(hazard.nodes.flatMap((id) => MAP.nodes[id]?.arms.map((arm) => arm.e.street) || []).filter(Boolean)),
];

function junctionAt(hazards, hazard, hint, [watchDe, watchEn]) {
  const streets = streetsAt(hazard);
  if (streets.length < 2) return null;
  for (const from of streets) {
    const base = {
      id: slug(from),
      hint,
      at: [Math.round(hazard.x), Math.round(hazard.z)],
      from,
      name: [from, streets.find((street) => street !== from)].join(' / '),
      watchDe,
      watchEn,
    };
    const ways = provenWays(hazards, base, KINDS[hint].ways);
    if (ways.length) return { ...base, ways };
  }
  return null;
}

const provenWays = (hazards, junction, ways) => {
  const proven = [];
  for (const way of ways) if (proven.length < 2 && proves(hazards, { ...junction, ways: [way] })) proven.push(way);
  return proven;
};

export function keepJunction(hazards, junction, log = console.log) {
  const names = junction.name.split(' / ');
  const away = ({ x, z }) => Math.hypot(junction.at[0] - x, junction.at[1] - z);
  const [hazard] = hazards
    .filter((h) => h.kind === 'accidents' && h.nodes.length && away(h) < MOVED)
    .filter((h) => names.every((name) => streetsAt(h).includes(name)))
    .sort((a, b) => away(a) - away(b));
  if (!hazard) return log(`  ${junction.name}: not found near its old place`) ?? null;
  const at = away(hazard) < SAME ? junction.at : [Math.round(hazard.x), Math.round(hazard.z)];
  if (proves(hazards, { ...junction, at }, passesTheTests)) return { ...junction, at };
  for (const from of [junction.from, ...names.filter((name) => name !== junction.from)]) {
    const ways = provenWays(hazards, { ...junction, at, from }, KINDS[junction.hint].ways);
    if (ways.length) return { ...junction, at, from, ways };
  }
  return log(`  ${junction.name}: no test drive proves it any more`) ?? null;
}

export function pickJunctions(hazards, log = console.log, kept = []) {
  const known = hazards
    .filter((h) => h.kind === 'accidents' && h.nodes.length)
    .map((hazard) => ({ hazard, hint: patternOf(hazard, MAP.nodes[hazard.nodes[0]]?.type === 'light') }))
    .filter(({ hint }) => hint)
    .sort((a, b) => b.hazard.count - a.hazard.count);
  const picked = [...kept];
  const far = ({ x, z }) => picked.every(({ at }) => Math.hypot(at[0] - x, at[1] - z) > APART);
  const add = (hint, line) => {
    const places = known.filter((q) => q.hint === hint && far(q.hazard)).slice(0, WANTED.tries);
    for (const { hazard } of places) {
      const junction = junctionAt(hazards, hazard, hint, KINDS[hint].lines[line]);
      if (!junction || picked.some(({ id }) => id === junction.id)) continue;
      log(`  ${junction.name}: ${hint}, ${hazard.count} accidents`);
      picked.push(junction);
      return;
    }
  };
  const kinds = [...new Set(known.map(({ hint }) => hint))];
  if (kept.length >= WANTED.least) return picked;
  for (const hint of kinds) if (picked.length < WANTED.kinds && !kept.some((j) => j.hint === hint)) add(hint, 0);
  for (const hint of kinds) if (picked.length < WANTED.least) add(hint, 1);
  return picked;
}
