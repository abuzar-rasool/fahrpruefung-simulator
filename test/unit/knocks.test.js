import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { busEmit } from '../../js/core/events.js';
import { knockFrame } from '../../js/render/knocks.js';
import { roadSheets } from '../../js/render/road-sheets.js';
import { plateBuilder } from '../../js/render/sign-tiles.js';
import { STREAM } from '../../js/render/stream.js';
import { staticInstanceCells } from '../../js/render/visibility.js';
import { W3 } from '../../js/render/world.js';

const POST = { x: 255.9, z: 40, height: 2.6 };
const NEIGHBOUR = { x: 262, z: 40, height: 2.6 };

const plateOn = ({ x, z, height }) => ({
  box: [x, z - 0.3, x, z + 0.3],
  lay(front) {
    const corner = (y, side) => front.v(x - 0.05, y, z + side, 0, 0);
    front.quad(corner(height - 0.6, -0.3), corner(height - 0.6, 0.3), corner(height, 0.3), corner(height, -0.3));
  },
});

function city(posts, { cells = false } = {}) {
  const poles = new InstancedMesh(new BoxGeometry(0.08, 1, 0.08), new MeshBasicMaterial(), posts.length);
  posts.forEach(({ x, z, height }, i) =>
    poles.setMatrixAt(i, new Matrix4().makeScale(1, height, 1).setPosition(x, 0, z)),
  );
  W3.signMaterials = [new MeshBasicMaterial(), new MeshBasicMaterial()];
  const tiles = plateBuilder(posts.map(plateOn));
  STREAM.on = true;
  poles.name = 'signPoles';
  STREAM.fixed = cells ? [] : [staticInstanceCells(poles, 300)];
  if (cells) W3.posts = null;
  STREAM.statics.clear();
  for (const key of tiles.keys()) {
    const steps = tiles.build(key);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const roads = step.value.map(({ geometry }) => new Mesh(geometry, W3.signMaterials[0]));
    for (const mesh of cells ? roads : []) {
      mesh.material = new MeshBasicMaterial();
      mesh.userData.ownMaterial = true;
    }
    for (const mesh of roads) mesh.name = 'front';
    STREAM.statics.set(key, { roads });
  }
  const plates = [...STREAM.statics.values()].flatMap(({ roads }) => roads);
  STREAM.sheets = cells ? null : roadSheets(new Group(), 4);
  STREAM.sheets?.show(plates);
  const seen = cells ? plates : [...STREAM.sheets.sheets.values()].map(({ mesh }) => mesh);
  if (cells) STREAM.statics.get('0,0').roads.push(poles);
  return () => {
    const corners = [];
    for (const { geometry } of seen)
      for (let i = 0; i < geometry.attributes.position.count; i++)
        corners.push(new Vector3().fromBufferAttribute(geometry.attributes.position, i));
    return corners;
  };
}

for (const cells of [false, true])
  test(`${cells ? 'on a map in cells the name plate' : 'in a large city the plate'} of a sign falls with its post, and stands again after the accident`, () => {
    const plates = city([POST, NEIGHBOUR], { cells });
    const before = plates();
    const mine = before.map((p) => Math.abs(p.x - POST.x) < 1);
    assert.equal(mine.filter(Boolean).length, 4);
    const car = { inv: 1, x: POST.x - 1.9, z: POST.z, h: 0, vx: 6, vz: 0, hl: 2.1, hw: 0.9 };
    const accident = { own: car, bodies: [car] };
    for (let t = 0; t < 2; t += 1 / 60) knockFrame(accident, t);
    plates().forEach((p, i) => {
      if (!mine[i]) return assert.ok(p.distanceTo(before[i]) < 1e-6, 'the next sign stands');
      assert.ok(p.y < 1.2 && p.x > POST.x + 1, `the plate lies at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`);
    });
    busEmit('accidentOver');
    plates().forEach((p, i) => assert.ok(p.distanceTo(before[i]) < 1e-5, 'it stands again'));
  });
