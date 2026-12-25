import { MAP, START } from '../core/map.js';
import { mapText } from '../core/map-file.js';
import { WORLD_BASE, worldCellUrl, testFile, testNumber } from '../core/world-format.js';
import { workTime } from '../core/world-window.js';
import { streamDrive } from '../sim/world-drive.js';
import { P } from '../sim/player.js';
import { roamSpot } from '../sim/roam.js';
import { tx } from '../ui/dom.js';
import { useFacts } from '../ui/hotspots.js';
import { currentPlace, launchStart, pickedPlace } from '../ui/seedui.js';
import { busEmit } from '../core/events.js';
import { loadHouses } from '../core/pavement-houses.js';

let drive = null;
let notice = null;
let transfer = 0;
let retryAt = 0;
let halted = false;
let pumpedAt = 0;
let manifest;
let from;

async function readTest(seed) {
  const id = from || Object.keys(manifest.tests)[0];
  const number = testNumber(manifest, id, seed);
  if (!number) return null;
  const url = manifest.base + testFile(id, number) + '?v=' + encodeURIComponent(manifest.revision);
  for (const retry of [false, true]) {
    try {
      const response = await fetch(url, {
        cache: retry ? 'reload' : 'force-cache',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('Missing world test');
      const test = await response.json();
      if (
        test.version !== manifest.version ||
        test.revision !== manifest.revision ||
        test.id !== id ||
        test.number !== number
      )
        throw new Error('Wrong world test');
      return test;
    } catch (error) {
      if (retry) throw error;
    }
  }
}

function show(waiting, failed = false) {
  if (!waiting) {
    notice?.remove();
    notice = null;
    return;
  }
  if (!notice) {
    notice = document.createElement('output');
    Object.assign(notice.style, {
      position: 'fixed',
      left: '50%',
      top: '20%',
      transform: 'translateX(-50%)',
      zIndex: '10000',
      padding: '.6rem 1rem',
      background: 'Canvas',
      color: 'CanvasText',
      borderRadius: '.5rem',
    });
    document.body.append(notice);
  }
  const message = failed
    ? tx('Kartendaten fehlen. Bitte lade die Seite neu.', 'Missing map data. Please reload the page.')
    : drive.error
      ? tx('Kartendaten fehlen. Neuer Versuch …', 'Missing map data. Retrying…')
      : tx('Karte lädt. Fahrt kurz angehalten.', 'Loading the map. Drive paused briefly.');
  if (notice.textContent !== message) notice.textContent = message;
}

export const connected = () => !!drive;
export const preparing = () => transfer > 0;

export function workOnWorld() {
  if (!drive || transfer) return;
  pump(halted);
}

function pump(standing) {
  const now = performance.now();
  const until = now + workTime(now - pumpedAt, standing);
  pumpedAt = now;
  if (drive.error && until > retryAt) {
    retryAt = until + 2000;
    drive.retry();
  }
  drive.work(() => performance.now() < until);
}

export function canDrive() {
  if (!drive) return true;
  if (transfer) return false;
  halted = !drive.ready(P);
  show(halted);
  return !halted;
}

const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
let serial = 0;
function startFrom(place) {
  if (!place || place === from || !manifest.centres[place]) return;
  drive.startAt(place);
  from = place;
}

export async function prepareStart(mode, spot, boot = false) {
  const turn = (transfer = ++serial);
  const exam = mode !== 'free' || spot?.at != null;
  startFrom(boot ? null : pickedPlace());
  try {
    const seed = MAP.seed;
    const test = exam ? await readTest(seed) : null;
    if (exam && !test) return null;
    if (turn !== transfer) return null;
    const where = Number.isFinite(spot?.x) && Number.isFinite(spot?.z) ? spot : test?.centre || drive.centre;
    drive.jump(where, test, seed);
    const started = performance.now();
    while (!drive.ready(where)) {
      if (drive.error || performance.now() - started > 180) show(true);
      pump(true);
      if (drive.pending) await breathe();
      if (turn !== transfer) return null;
    }
    const search = spot && !spot.edgeId && spot.at == null;
    const start = search ? roamSpot(MAP, where.x, where.z, { heading: spot.h, keepStreet: true }) : spot;
    if (start?.edgeId && !exam) {
      const e = MAP.edges[start.edgeId];
      if (!e) throw new Error('Start street unavailable');
      START.edge = MAP.role.start = e.id;
      START.s = e.poly.project(where.x, where.z).s;
    }
    return { spot: start };
  } catch (error) {
    if (turn !== transfer) return null;
    transfer = 0;
    show(true, true);
    throw error;
  } finally {
    if (turn === transfer) {
      transfer = 0;
      show(false);
    }
  }
}

export async function openWorld(id, query) {
  const base = WORLD_BASE + id + '/';
  try {
    const response = await fetch(base + 'world.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Missing world manifest');
    manifest = await response.json();
    manifest.base = base;
    const last = currentPlace()?.id;
    if (manifest.houses) manifest.graph.houses = await loadHouses(base + 'houses.json');
    from =
      query.get('place') ||
      (manifest.centres[last] && last) ||
      manifest.graph.starts?.find((s) => s.at[0] === manifest.graph.start[0] && s.at[1] === manifest.graph.start[1])
        ?.id;
    drive = streamDrive(
      manifest,
      async (key, signal, retry) => {
        const response = await fetch(worldCellUrl(manifest, key), {
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
          cache: retry ? 'reload' : 'force-cache',
        });
        if (!response.ok) throw new Error('Missing world cell ' + key);
        return mapText(response);
      },
      (view, jump) => {
        if (view.world.facts) useFacts(view.world.facts);
        busEmit('worldChange', view, jump);
      },
      from,
    );
  } catch (error) {
    show(true, true);
    throw error;
  }
  const point =
    query.has('wx') && query.has('wz')
      ? { x: Number(query.get('wx')), z: Number(query.get('wz')) }
      : launchStart(query.toString(), id).at;
  const { spot } = await prepareStart('free', query.get('go') === 'exam' ? null : point, true);
  return { mode: 'free', spot };
}
