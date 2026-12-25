import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { namePlate } from '../../js/core/world-format.js';
import { CITIES } from '../../js/data/cities.js';
import { SIGN_ATLAS_MAX, signAtlas } from '../../js/render/sign-atlas.js';
import { NAME_BACK, nameBuilder, nameSheet } from '../../js/render/sign-tiles.js';
import { squareAt } from '../../js/render/squares.js';
import { streetProps } from '../../js/render/streetprops.js';
import { signQuad } from '../../js/render/world-squares.js';
import { plateAt } from '../../js/render/world.js';
import { checkSigns, findings, signNames } from '../../tools/city_check.js';
import { useTown } from '../helpers/district.js';

const faces = (n) => Array.from({ length: n }, (_, i) => 'face' + i);
const names = (n) => Array.from({ length: n }, (_, i) => 'sn:Straße ' + i);

function apart({ cells, width, height }, count) {
  assert.ok(width <= SIGN_ATLAS_MAX && height <= SIGN_ATLAS_MAX, `${width} x ${height}`);
  assert.equal(cells.size, count);
  const places = [...cells.values()].map(([x, y, w, h = w]) => ({ x, y, w, h }));
  places.forEach((a, i) => {
    assert.ok(a.x > 0 && a.y > 0 && a.x + a.w < width && a.y + a.h < height);
    for (const b of places.slice(0, i))
      assert.ok(
        a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h,
        'two signs share a place',
      );
  });
  return [width, height];
}

function withCanvas(run) {
  const before = globalThis.document;
  const canvases = [];
  globalThis.document = {
    createElement() {
      const drawn = [];
      const canvas = { drawn, getContext: () => ({ drawImage: (image, ...at) => drawn.push([image.type, ...at]) }) };
      canvases.push(canvas);
      return canvas;
    },
  };
  try {
    return run(canvases);
  } finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
}

const art = (type) => ({ canvas: { type, width: 256 }, ratio: 0.48 });
function finish(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

test('the traffic signs of every city fit into one picture that all graphics cards take', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const shared = signNames(MAP).filter((type) => !namePlate(type));
    const [width, height] = apart(signAtlas([...shared, NAME_BACK]), shared.length + 1);
    assert.ok(width === 2048 && height <= 4096, `${id}: ${width} x ${height}`);
  }
});

test('the picture is as high as the signs need and gets wider only when it would be too high', () => {
  assert.deepEqual(apart(signAtlas(faces(1)), 1), [2048, 256]);
  assert.deepEqual(apart(signAtlas(faces(60)), 60), [2048, 2048]);
  assert.deepEqual(apart(signAtlas(faces(95)), 95), [2048, 3072]);
  assert.deepEqual(apart(signAtlas(faces(300)), 300), [4096, 4864]);
});

test('each street name of a square has its own place in the picture of the square', () => {
  for (const count of [1, 2, 3, 5, 8, 16, 40])
    for (const width of [128, 256]) apart(nameSheet(names(count), width), count);
});

test('every street name plate of Offenbach shows its own name, exactly once over all squares', () => {
  useTown('offenbach');
  const plates = streetProps(MAP, { has: () => true })
    .signs.filter((q) => namePlate(q.type))
    .map((q) => ({ type: q.type, quad: signQuad(q), at: [q.x, q.baseY + q.height, q.z], halves: 0 }));
  const builder = nameBuilder(plates, { art, plateAt, width: 128 });
  const middle = (list) => (Math.min(...list) + Math.max(...list)) / 2;
  withCanvas((canvases) => {
    for (const key of builder.keys()) {
      const [front] = finish(builder.build(key));
      if (!front) continue;
      const { drawn, width, height } = canvases.at(-1);
      const { position, uv } = front.geometry.attributes;
      const index = [...front.geometry.index.array];
      for (let i = 0; i < index.length; i += 3) {
        const corners = index.slice(i, i + 3);
        const x = middle(corners.map((v) => uv.getX(v))) * width;
        const y = (1 - middle(corners.map((v) => uv.getY(v)))) * height;
        const [name] = drawn.find((d) => x > d[5] && x < d[5] + d[7] && y > d[6] && y < d[6] + d[8]);
        const at = ['getX', 'getY', 'getZ'].map((get) => middle(corners.map((v) => position[get](v))));
        const plate = plates.find((q) => q.type === name && q.at.every((v, k) => Math.abs(v - at[k]) < 0.01));
        assert.ok(plate, `${name} is shown at ${at.map(Math.round)} where no such sign stands`);
        plate.halves++;
      }
    }
  });
  assert.ok(plates.length > 1000);
  assert.deepEqual(
    plates.filter(({ halves }) => halves !== 2),
    [],
  );
});

test('a square draws only its own street names, not those of the whole city', () => {
  const sign = (name, x) => ({
    type: 'sn:' + name,
    quad: signQuad({ x, z: 100, h: 0, height: 2.7, baseY: 0, hh: 0.23, w: 0.95 }),
  });
  const signs = [sign('Weg', 100), sign('Weg', 150), sign('Allee', 200), sign('Ring', 700)];
  const builder = nameBuilder(signs, { art, plateAt, width: 128 });
  withCanvas((canvases) => {
    const [front] = finish(builder.build(squareAt(100, 100)));
    assert.deepEqual(
      canvases[0].drawn.map(([type]) => type),
      ['sn:Weg', 'sn:Allee'],
    );
    assert.equal(front.material.map.image, canvases[0]);
    assert.equal(front.material.userData.envRetro, 1, 'headlights light it up like the other signs');
    assert.equal(canvases.length, 1);
  });
  assert.equal(builder.has(squareAt(400, 100)), false);
});

test('a map in cells needs the signs of one view, not of the whole map', () => {
  useTown('frankfurt');
  const all = signNames(MAP);
  const view = signNames(MAP, 1000);
  assert.ok(view.length > 0 && view.length < all.length);
  assert.ok(view.every((name) => all.includes(name)));
});

test('the check does not count street names for the size, and refuses a city whose signs do not fit', () => {
  const good = findings();
  checkSigns([...faces(99), ...names(12000)], good);
  assert.match(good.notes[0], /12000 of them street names. The other signs need a picture of 2048 x 3328/);
  const bad = findings();
  checkSigns(faces(1100), bad);
  assert.match(bad.problems[0], /stay black/);
});
