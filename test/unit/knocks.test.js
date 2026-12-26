import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { busEmit } from '../../js/core/events.js';
import { MAP } from '../../js/core/map.js';
import { knockFrame } from '../../js/render/knocks.js';
import { roadSheets } from '../../js/render/road-sheets.js';
import { plateBuilder } from '../../js/render/sign-tiles.js';
import { STREAM } from '../../js/render/stream.js';
import { streetProps } from '../../js/render/streetprops.js';
import { staticInstanceCells } from '../../js/render/visibility.js';
import { signQuad } from '../../js/render/world-squares.js';
import { W3, plateAt } from '../../js/render/world.js';
import { closeCity } from '../helpers/exam-drive.js';
import { realTown } from '../helpers/real-town.js';

const POST = { x: 255.9, z: 40, height: 2.6 };
const NEIGHBOUR = { x: 262, z: 40, height: 2.6 };

const plateOn = ({ x, z, height }) => ({
  box: [x, z - 0.3, x, z + 0.3],
  lay(front) {
    const corner = (y, side) => front.v(x - 0.05, y, z + side, 0, 0);
    front.quad(corner(height - 0.6, -0.3), corner(height - 0.6, 0.3), corner(height, 0.3), corner(height, -0.3));
  },
});

function city(posts, { cells = false, plates: laid = posts.map(plateOn) } = {}) {
  const poles = new InstancedMesh(new BoxGeometry(0.08, 1, 0.08), new MeshBasicMaterial(), posts.length);
  posts.forEach(({ x, y = 0, z, height }, i) =>
    poles.setMatrixAt(i, new Matrix4().makeScale(1, height, 1).setPosition(x, y, z)),
  );
  W3.signMaterials = [new MeshBasicMaterial(), new MeshBasicMaterial()];
  const tiles = plateBuilder(laid);
  STREAM.on = true;
  poles.name = 'signPoles';
  STREAM.fixed = cells ? [] : [staticInstanceCells(poles, 300)];
  if (cells) W3.posts = null;
  STREAM.statics.clear();
  for (const key of tiles.keys()) {
    const steps = tiles.build(key);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const roads = step.value.map(({ name, geometry }) => {
      const mesh = new Mesh(geometry, W3.signMaterials[name === 'back' ? 1 : 0]);
      mesh.name = name;
      return mesh;
    });
    for (const mesh of cells ? roads : []) {
      mesh.material = new MeshBasicMaterial();
      mesh.userData.ownMaterial = true;
    }
    STREAM.statics.set(key, { roads });
  }
  const plates = [...STREAM.statics.values()].flatMap(({ roads }) => roads);
  STREAM.sheets = cells ? null : roadSheets(new Group(), 4);
  STREAM.sheets?.show(plates);
  const seen = cells ? plates : [...STREAM.sheets.sheets.values()].map(({ mesh }) => mesh);
  if (cells) STREAM.statics.get('0,0').roads.push(poles);
  return (name = '') => {
    const corners = [];
    for (const mesh of seen) {
      if (!mesh.name.startsWith(name)) continue;
      const { position, uv } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++)
        corners.push(Object.assign(new Vector3().fromBufferAttribute(position, i), { picture: uv.getX(i) }));
    }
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

test('an end sign on the back of its start sign shows its own picture to drivers who leave, also when the post falls', () => {
  realTown('paderborn');
  const { signs, poles } = streetProps(MAP, { has: () => true });
  closeCity();
  for (const kinds of [
    ['ortA', 'ortE'],
    ['z30', 'z30end'],
    ['vb', 'vbend'],
  ]) {
    const onPost = (p) => signs.filter((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.12);
    const pole = poles.find((p) => p.kind === 'sign' && kinds.every((kind) => onPost(p).some((s) => s.type === kind)));
    const pair = onPost(pole);
    const plates = pair.map((s, i) => plateAt(signQuad(s), i + 1, 0, i + 1, 1));
    const seen = city([{ x: pole.x, y: pole.y, z: pole.z, height: pole.h }], { plates });
    const showing = (name, i) => seen(name).filter(({ picture }) => picture === i + 1);
    const stood = pair.map((_, i) => showing('sheet_front', i));
    for (const [i, { type, x, z, h }] of pair.entries()) {
      if (!kinds.includes(type)) continue;
      const ahead = (p) => (p.x - x) * Math.cos(h) + (p.z - z) * Math.sin(h);
      const nearest = Math.min(
        ...['sheet_front', 'sheet_back'].flatMap((name) => seen(name).filter((p) => p.picture)).map(ahead),
      );
      assert.ok(stood[i].length >= 4, `${type} is drawn`);
      assert.ok(
        stood[i].every((p) => ahead(p) < nearest + 0.01),
        `nothing on the post is in front of ${type}`,
      );
    }
    const car = { inv: 1, x: pole.x - 1.9, z: pole.z, h: 0, vx: 6, vz: 0, hl: 2.1, hw: 0.9 };
    const accident = { own: car, bodies: [car] };
    for (let t = 0; t < 2; t += 1 / 60) knockFrame(accident, t);
    pair.forEach(({ type }, i) =>
      showing('sheet_front', i).forEach((p, k) =>
        assert.ok(p.y < stood[i][k].y - 0.5 && p.x > pole.x + 0.5, `${type} falls with its post`),
      ),
    );
    busEmit('accidentOver');
    pair.forEach(({ type }, i) =>
      showing('sheet_front', i).forEach((p, k) =>
        assert.ok(p.distanceTo(stood[i][k]) < 0.002, `${type} stands again with its own picture`),
      ),
    );
  }
});
