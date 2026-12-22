import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAP, START } from '../../js/core/map.js';
import { PIECES, cityPiece, namedPiece, pieceRoute, usePiece } from '../../js/core/piece.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { CITY_GRAPH } from '../helpers/fingerprint.js';

const CITY = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));

const close = () => {
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
};

function driveThrough(goals) {
  const steps = pieceRoute(MAP, goals);
  assert.ok(steps && steps.length, 'a route through the piece');
  setRng(mulberry32(1));
  startSimDrive('demo');
  const seen = new Set();
  let after = 0;
  for (let n = 0; n < 60 * 600 && EX.phase === 'drive' && !EX.crash && AP.on && after < 60 * 10; n++) {
    driveStep(1 / 60, {}, null);
    if (P.e) seen.add(P.e.id);
    if (!EX.plan.length) after++;
  }
  const serious = EX.faults.filter((f) => f.sev >= 2).map((f) => `${f.code}@${f.t.toFixed(0)} ${f.road}`);
  assert.equal(EX.crash, null);
  assert.deepEqual(serious, []);
  assert.equal(EX.plan.length, 0, 'the whole route is driven');
  for (const st of steps) assert.ok(seen.has(st.out), `${st.out} driven`);
}

test('a 500 m piece of the city builds a working map with portals at its border in well under a second', () => {
  try {
    const piece = cityPiece(CITY, CITY.start[0], CITY.start[1], 500);
    usePiece(piece);
    const t0 = performance.now();
    const M = usePiece(piece);
    const ms = performance.now() - t0;
    assert.ok(M && M.info.city, 'built');
    assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);
    const portals = M.nodeList.filter((n) => n.type === 'portal');
    assert.ok(portals.length >= 8, `${portals.length} portals`);
    for (const n of portals) assert.ok(Math.hypot(n.x - CITY.start[0], n.z - CITY.start[1]) > 500, n.id);
    for (const e of M.edgeList)
      assert.ok(/^q\d+$/.test(e.id) && CITY.edges[+e.id.slice(1)], `${e.id} keeps its city id`);
  } finally {
    close();
  }
});

test('the TÜV piece drives out of the yard onto Rowentastraße and Waldstraße', () => {
  try {
    usePiece(namedPiece(CITY, 'tuv'));
    assert.ok(MAP.edges[START.edge].lot, 'the drive starts in the yard');
    driveThrough([(e) => e.street === 'Waldstraße']);
  } finally {
    close();
  }
});

test('the signal-pair piece drives through the median link of Waldstraße', () => {
  try {
    usePiece(namedPiece(CITY, 'pair'));
    const link = MAP.edgeList.find((e) => e.pairLink);
    assert.ok(link && link.na.paired && link.nb.paired, 'both lights of the pair are in the piece');
    driveThrough([link.id]);
  } finally {
    close();
  }
});

test('the Friedrichsring piece drives through its signal pair', () => {
  try {
    usePiece(namedPiece(CITY, 'ring'));
    assert.ok(Object.keys(PIECES).includes('ring'));
    driveThrough([(e) => !!e.pairLink]);
  } finally {
    close();
  }
});
