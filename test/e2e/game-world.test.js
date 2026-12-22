import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('wet starts keep textured asphalt and junctions face the daylight', ONE_TEST, async () => {
  const g = await game('?seed=7&weather=regen&time=abend&nointro');
  await g.page.waitForFunction(() =>
    scene.children.some((o) => o.material?.map?.macro === 0.16 && o.material.normalMap && o.material.vertexColors),
  );
  const wrongSide = await g.page.evaluate(() => {
    const roads = scene.children.filter((o) => o.material?.map?.macro === 0.16 && o.material.vertexColors);
    let inverted = 0;
    for (const road of roads) {
      const p = road.geometry.attributes.position;
      const index = road.geometry.index.array;
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i];
        const b = index[i + 1];
        const c = index[i + 2];
        const normalY =
          (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        if (normalY < -0.001) inverted++;
      }
    }
    return inverted;
  });
  assert.equal(wrongSide, 0);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('every garage in town has a driveway with a lowered kerb, in a generated town', ONE_TEST, async () => {
  for (const query of ['?seed=7&nointro']) {
    const g = await game(query);
    const r = await g.page.evaluate(() => {
      const { MAP } = window.fahrsim.core_map;
      const { SCENERY } = window.fahrsim.render_scenery;
      const { kerbAt } = window.fahrsim.core_kerbs;
      let garages = 0;
      window.fahrsim.render_view.scene.traverse((o) => {
        if (o.isInstancedMesh && o.name === 'prop_garage') garages += o.count;
      });
      const inside = (P, x, z) => {
        let c = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++)
          if (P[i][1] > z !== P[j][1] > z && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
            c = !c;
        return c;
      };
      const bad = [];
      for (const d of MAP.drives) {
        const e = MAP.edges[d.e];
        const x = d.x + Math.cos(d.h) * (e.sw + 0.5);
        const z = d.z + Math.sin(d.h) * (e.sw + 0.5);
        if (!SCENERY.drives.some((q) => inside(q.P, x, z))) bad.push(d.id + ' has no paved drive');
        if (kerbAt(e, d.s, d.side).kind !== 'drive') bad.push(d.id + ' has a high kerb');
        for (const [a, b] of MAP.kerbPlan.zones.get(e) || [])
          if (d.s + d.w / 2 > a && d.s - d.w / 2 < b) bad.push(d.id + ' is at a reversing corner');
      }
      return { garages, drives: MAP.drives.length, bad: bad.slice(0, 5) };
    });
    assert.ok(r.drives > 100, `${query}: only ${r.drives} driveways`);
    assert.equal(r.garages, r.drives, `${query}: ${r.garages} garages for ${r.drives} driveways`);
    assert.deepEqual(r.bad, [], query);
    await g.page.context().close();
  }
});

test('every lowered kerb at a crossing is drawn lowered, also on the side of a parking bay', ONE_TEST, async () => {
  for (const query of ['?seed=7&nointro']) {
    const g = await game(query);
    const r = await g.page.evaluate(() => {
      const { MAP } = window.fahrsim.core_map;
      const low = new Map();
      const key = (x, z) => Math.floor(x) + ',' + Math.floor(z);
      window.fahrsim.render_view.scene.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || !o.material || !o.material.color) return;
        const hex = o.material.color.getHex();
        if (hex !== 0x9b9790) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          if (y > 0.08) continue;
          const k = key(p.getX(i), p.getZ(i));
          if (!low.has(k)) low.set(k, []);
          low.get(k).push([p.getX(i), p.getZ(i)]);
        }
      });
      const drawn = (x, z) => {
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++)
            for (const [a, b] of low.get(key(x + dx, z + dz)) || []) if (Math.hypot(a - x, b - z) < 0.1) return true;
        return false;
      };
      let checked = 0;
      let bay = 0;
      const bad = [];
      for (const e of MAP.edgeList)
        for (const k of e.lowered || []) {
          if (k.kind === 'drive' || k.s0 - 0.5 < e.trimA || k.s1 + 0.5 > e.len - e.trimB) continue;
          const q = e.poly.at(k.s0);
          const x = q.x - q.dz * k.side * (e.hw + 0.18);
          const z = q.z + q.dx * k.side * (e.hw + 0.18);
          checked++;
          if (e.bay && e.bay.side === k.side) bay++;
          if (!drawn(x, z))
            bad.push(`${e.id}:${k.kind} at ${k.s0.toFixed(1)}${e.bay && e.bay.side === k.side ? ' (bay side)' : ''}`);
        }
      return { checked, bay, bad: bad.slice(0, 5) };
    });
    assert.ok(r.checked > 20, `${query}: only ${r.checked} lowered kerbs`);
    assert.ok(r.bay > 0, `${query}: no lowered kerb on a bay side`);
    assert.deepEqual(r.bad, [], query);
    await g.page.context().close();
  }
});

test('Offenbach walkers keep their bodies and clothes near the car and stay drawn further away', ONE_TEST, async () => {
  const g = await game('?town=offenbach&city=1&nointro&time=tag&weather=klar&seed=7');
  await g.page.waitForFunction(
    () => window.scene?.getObjectByName('crowd') && scene.getObjectByName('pedestrians')?.children.length >= 6,
  );
  const views = await g.page.evaluate(() => {
    const { vehSync } = window.fahrsim.render_world;
    const people = scene.getObjectByName('pedestrians');
    const crowd = scene.getObjectByName('crowd');
    const original = TR.peds;
    const ids = Array.from({ length: 15 }, (_, i) => 20000 + i);
    const group = ids.map((id, i) => ({
      id,
      type: 'ped',
      x: P.x + i * 0.2,
      z: P.z,
      h: 0,
      v: 1,
      color: 0xbb2244,
      distance: 0,
    }));
    const lookAt = (distance, i) => {
      group.reverse();
      vehSync(2 + i / 30, { x: P.x, z: P.z + distance });
      const bodies = people.children
        .filter((o) => o.visible && ids.includes(o.userData.personId))
        .map((o) => {
          const parts = [];
          o.traverse((m) => {
            if (m.isMesh) parts.push([m.geometry.uuid, m.material.map?.uuid, m.material.color.getHex()]);
          });
          return [o.userData.personId, parts];
        })
        .sort((a, b) => a[0] - b[0]);
      let far = 0;
      for (let k = 0; k < crowd.maxInstanceCount; k++) far += crowd.getVisibleAt(k);
      return { distance, bodies, far };
    };
    try {
      TR.peds = group;
      return [5, 60, 8, 40, 4].map(lookAt);
    } finally {
      TR.peds = original;
    }
  });
  const near = views.filter((v) => v.distance < 10);
  assert.equal(near[0].bodies.length, 15);
  for (const view of near.slice(1)) assert.deepEqual(view.bodies, near[0].bodies);
  for (const view of views.filter((v) => v.distance > 30)) {
    assert.equal(view.bodies.length, 0);
    assert.ok(view.far >= 15, `${view.far} people drawn at ${view.distance} m`);
  }
  assert.deepEqual(g.errors, []);
});
