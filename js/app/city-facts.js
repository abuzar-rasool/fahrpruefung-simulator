import { applyStreetFacts } from '../core/activities.js';
import { factsUrl, loadAreas, loadFacts } from '../core/facts.js';
import { MAP, cityFacts, cityGraphUrl } from '../core/map.js';
import { hyp } from '../core/util.js';
import { forgetRiderPlaces } from '../sim/local-traffic.js';
import { addHazards } from '../ui/hotspots.js';

export const FACTS_AROUND = { reach: 3000, step: 200 };

let last = null;

export async function startFacts(graph, raw, read = undefined) {
  const facts = await loadFacts('', graph, async () => raw);
  const [x, z] = graph.start || [0, 0];
  if (facts.areas) await loadAreas(facts, factsUrl(cityGraphUrl(graph.id)), { x, z }, FACTS_AROUND.reach, read);
  return facts;
}

export async function followFacts({ x, z }, read = undefined) {
  const facts = MAP.city ? cityFacts() : null;
  if (!facts?.areas?.left.length) return;
  if (last?.facts === facts && hyp(last.x - x, last.z - z) < FACTS_AROUND.step) return;
  last = { facts, x, z };
  const { count, hazards } = await loadAreas(
    facts,
    factsUrl(cityGraphUrl(MAP.town)),
    { x, z },
    FACTS_AROUND.reach,
    read,
  );
  if (!count || cityFacts() !== facts) return;
  applyStreetFacts(MAP.edgeList, facts);
  forgetRiderPlaces();
  addHazards(hazards);
}
