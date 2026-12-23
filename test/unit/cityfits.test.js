import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { readFacts } from '../../js/core/facts.js';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { FIT_TABLE, cornerFits, cornerKerbs, fitCode, fitKey, mouthExt, useFitTable } from '../../js/core/kerbs.js';
import { town } from '../helpers/game.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

const cityDir = (city) => path.join(ROOT, 'public', 'towns', city.id, 'v' + (city.version || 1));

const close = () => {
  useFitTable(null);
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
};

function loadCity(city, seed, route = 'exam') {
  const dir = cityDir(city);
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const factsFile = path.join(dir, 'facts.json');
  const facts = fs.existsSync(factsFile) ? JSON.parse(fs.readFileSync(factsFile, 'utf8')) : null;
  setCityGraph(graph, facts ? readFacts(facts, graph) : null);
  MAP.town = city.id;
  MAP.city = true;
  MAP.cityOnly = city.profile === 'district' || route === 'city';
  MAP.built = false;
  if (city.profile === 'district') assert.ok(buildPieceMap(seed), `district map builds for ${city.id}`);
  else town(seed);
}

function kerbSignature(n) {
  const corners = cornerKerbs(n).map((c) => ({
    a: c.a.id,
    b: c.b.id,
    out: c.out,
    pts: c.poly.p.map((q) => [q.x, q.z]),
  }));
  const ext = n.arms.map((a) => [a.e.id, a.end, mouthExt(a.e, a.end, 1), mouthExt(a.e, a.end, -1)]);
  return { key: fitKey(n), code: fitCode(n), corners, ext };
}

test('every registered city ships up-to-date stored corner fits that hit the table', () => {
  for (const city of CITIES) {
    try {
      assert.equal(city.fits, true, `${city.id} should enable stored fits in js/data/cities.js`);
      const file = path.join(cityDir(city), 'fits.json');
      assert.ok(fs.existsSync(file), `missing ${path.relative(ROOT, file)}; run node tools/build_city_fits.js write`);
      const table = JSON.parse(fs.readFileSync(file, 'utf8'));
      useFitTable(table);
      assert.ok(
        FIT_TABLE.table,
        `${city.id}: stored fits version does not match js/core/kerbs.js; run node tools/build_city_fits.js write`,
      );
      loadCity(city, 1, 'city');
      const realNodes = MAP.nodeList.filter((n) => n.real && n.arms.length >= 2);
      for (const n of realNodes) cornerFits(n);
      assert.equal(
        FIT_TABLE.misses,
        0,
        `${city.id}: ${FIT_TABLE.misses} misses out of ${realNodes.length} junctions; run node tools/build_city_fits.js write`,
      );
      assert.equal(FIT_TABLE.hits, realNodes.length, `${city.id}: every real junction hits the stored table`);
    } finally {
      close();
    }
  }
});

test('the stored corner fits of every city give the same kerbs and corners as fitting each junction live', () => {
  for (const city of CITIES) {
    try {
      const table = JSON.parse(fs.readFileSync(path.join(cityDir(city), 'fits.json'), 'utf8'));
      useFitTable(table);
      loadCity(city, 7);
      const realNodes = MAP.nodeList.filter((n) => n.real && n.arms.length >= 2);
      const ids = realNodes.map((n) => n.id);
      const stride = city.profile === 'district' ? 1 : 9;
      const sample = [
        ...new Set(
          ids
            .filter((_, k) => k % stride === 0)
            .concat(MAP.route.map((st) => st.node).filter((id) => MAP.nodes[id]?.real)),
        ),
      ];
      const stored = new Map(sample.map((id) => [id, kerbSignature(MAP.nodes[id])]));
      for (const n of realNodes) cornerFits(n);
      assert.ok(
        FIT_TABLE.hits >= realNodes.length * 0.9,
        `${city.id} seed 7: only ${FIT_TABLE.hits} hits and ${FIT_TABLE.misses} misses out of ${realNodes.length}`,
      );
      useFitTable(null);
      loadCity(city, 7);
      for (const [id, want] of stored) {
        assert.deepEqual(kerbSignature(MAP.nodes[id]), want, `${city.id} ${id}`);
      }
    } finally {
      close();
    }
  }
});
