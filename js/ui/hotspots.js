import { busEmit, busOn } from '../core/events.js';
import { loadProgress } from '../core/learning.js';
import { MAP, sigState } from '../core/map.js';
import { junctionsOf } from '../core/starts.js';
import { SIM } from '../core/state.js';
import { escHtml } from '../core/util.js';
import { PATTERN_HINTS } from '../data/hotspots.js';
import { EX } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { isTrainedJunction, junctionSpots } from '../sim/spots.js';
import { TR } from '../sim/traffic.js';
import { $, bi } from './dom.js';
import { PRACTICE_MODES } from './modes.js';

const ENOUGH = { count: 5, typeCount: 3 };
const APPROACH = { far: 100, near: 30, speed: 1 };
const SHOW_S = 5;
const INSTRUCTION_S = 4;

const CITY = { facts: null, hints: new Map() };
const RUN = { told: new Set(), now: null, since: 0 };

const junctionsHere = () => junctionsOf(MAP.world?.graph || { id: MAP.town });

export function patternOf({ pattern, clear, count, typeCount, typeBike, typeFoot }, light) {
  if (!clear || count < ENOUGH.count || typeCount < ENOUGH.typeCount) return null;
  const mostly = (part) => part * 2 >= typeCount;
  if (pattern === 'crossing') return mostly(typeBike) ? 'crossingBike' : light ? 'crossingLight' : 'crossing';
  if (pattern === 'turning') return mostly(typeBike) ? 'turningBike' : mostly(typeFoot) ? 'turningFoot' : 'turning';
  return pattern === 'following' || pattern === 'pedestrian' ? pattern : null;
}

function hintsByNode(hazards, junctions, nodes) {
  const hints = new Map();
  for (const hazard of hazards) {
    if (hazard.kind !== 'accidents' || !hazard.nodes.length) continue;
    const chosen = junctions.find((junction) => isTrainedJunction(hazard, junction));
    const pattern = chosen?.hint || patternOf(hazard, nodes[hazard.nodes[0]]?.type === 'light');
    if (!pattern) continue;
    const [de, en] = PATTERN_HINTS[pattern];
    const hint = { id: 'hotspot', keys: [], icon: 'eye', de, en };
    for (const id of hazard.nodes) hints.set(id, hint);
  }
  return hints;
}

export function useFacts(facts) {
  CITY.facts = facts.problem ? null : facts;
  CITY.hints = CITY.facts ? hintsByNode(facts.hazards, junctionsHere(), MAP.nodes) : new Map();
  forgetHints();
  renderSources();
  busEmit('factsReady');
}

export function addHazards(hazards) {
  for (const [id, hint] of hintsByNode(hazards, junctionsHere(), MAP.nodes)) CITY.hints.set(id, hint);
}

export function practiceJunctions() {
  if (!CITY.facts) return [];
  const { skills } = loadProgress();
  return junctionSpots(MAP, CITY.facts.hazards, junctionsHere(), (id) => skills[id]?.attempts || 0);
}

export const junctionYears = () => CITY.facts?.hazards.find((hazard) => hazard.kind === 'accidents')?.years || null;

export function forgetHints() {
  RUN.told.clear();
  RUN.now = null;
}

function quiet() {
  if (!PRACTICE_MODES.includes(SIM.mode) || !SIM.opt.hint) return false;
  if (SIM.lesson && !SIM.lesson.junction) return false;
  if (EX.phase !== 'drive' || EX.task || EX.speedWarning || !P.apNode || P.jx) return false;
  if (EX.said && EX.t - EX.said.t < INSTRUCTION_S) return false;
  return P.apNode.type !== 'light' || sigState(P.apNode, P.e.id, TR.time, P.apConn?.turn) === 'g';
}

export function hotspotHint(otherPrompt = false) {
  if (!CITY.hints.size) return null;
  const hint = !otherPrompt && quiet() ? CITY.hints.get(P.apNode.id) : null;
  if (RUN.now) {
    if (hint !== RUN.now || EX.t - RUN.since > SHOW_S) RUN.now = null;
    return RUN.now;
  }
  if (!hint || RUN.told.has(hint) || P.v < APPROACH.speed) return null;
  if (P.apDist > APPROACH.far || P.apDist < APPROACH.near) return null;
  RUN.told.add(hint);
  RUN.now = hint;
  RUN.since = EX.t;
  return hint;
}

const LINK = /https:\/\/[^\s)]+/g;
const inEnglish = (note) =>
  note
    .replace('bearbeitet', 'modified')
    .replace('Haltestellen und Fahrplan', 'Stops and timetable')
    .replace(
      'Querungen, Schulen, Kindergärten, Spielplätze und für Radfahrer offene Einbahnstraßen',
      'Crossings, schools, kindergartens, playgrounds and one-way streets open to cyclists',
    );
const withLinks = (note) =>
  escHtml(note).replace(LINK, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`);

export const sourcesHtml = (sources) =>
  sources.map((note) => `<li>${bi(withLinks(note), withLinks(inEnglish(note)))}</li>`).join('');

function renderSources() {
  const list = typeof document === 'undefined' ? null : $('factSources');
  if (!list) return;
  list.innerHTML = sourcesHtml(CITY.facts?.sources || []);
  $('factSourcesBox').hidden = !CITY.facts;
}

busOn('driveStart', forgetHints);
busOn('keptDriving', forgetHints);
