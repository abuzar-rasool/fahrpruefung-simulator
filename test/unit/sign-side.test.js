import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { SIGN_IMG } from '../../js/data/signs.js';
import { PIC_ONLY, streetProps } from '../../js/render/streetprops.js';
import { closeCity } from '../helpers/exam-drive.js';
import { town } from '../helpers/game.js';
import { realTown } from '../helpers/real-town.js';

const drawn = (type) => !PIC_ONLY.test(type) || type in SIGN_IMG;
const START_OF = { ortE: 'ortA', z30end: 'z30', vbend: 'vb', fstrend: 'fstr' };
const PLATE = /^(zz|hs:)/;
const STANDS_ALONG_THE_STREET = /^ow_/;
const AT_BOTH_CORNERS = /^(nokfz|noveh)$/;
const PAIR = 12;
const ROOM_FOR_A_SIGN = 8;
const LOOKS_AT = [12, 20, 30, 40];
const SIGHT = 45;
const EYE = 1.25;

function signsWithTheirStreet() {
  const { signs, poles } = streetProps(MAP, { has: drawn, lampProps: true });
  const posts = new Map();
  const cell = (x, z) => `${Math.round(x)} ${Math.round(z)}`;
  const near = ({ x, z }) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => posts.get(cell(x + i, z + j)) || []));
  for (const p of poles)
    if (p.kind === 'sign') posts.set(cell(p.x, p.z), [...(posts.get(cell(p.x, p.z)) || []), { ...p, signs: [] }]);
  const placed = [];
  for (const sign of signs) {
    const post = near(sign).find(
      (p) => Math.hypot(p.x - sign.x, p.z - sign.z) < 0.12 && Math.abs(p.y - sign.baseY) < 0.3,
    );
    if (!post) continue;
    post.signs.push(sign);
    const tags = [post, ...(post.shared || [])];
    const ofItsKind = tags.filter((p) => p.type === sign.type);
    const streets = new Set((ofItsKind.length ? ofItsKind : tags).map((p) => MAP.edges[p.edge]).filter((e) => e?.poly));
    let own = null;
    for (const e of streets) {
      const { s, d, dist } = e.poly.project(sign.x, sign.z);
      const at = e.poly.at(s);
      const along = at.dx * Math.cos(sign.h) + at.dz * Math.sin(sign.h);
      if (Math.abs(along) > 0.8 && (!own || dist < own.dist))
        own = { e, dist, right: d * along > 0, dir: Math.sign(along), s };
    }
    if (own) placed.push({ ...sign, ...own, post });
  }
  return placed;
}

const alsoOnTheRight = (sign, all) =>
  all.some(
    (q) => q.right && q.type === sign.type && q.dir === sign.dir && q.e === sign.e && Math.abs(q.s - sign.s) < PAIR,
  );
const onTheBackOfItsStart = ({ type, post }) => post.signs.some((q) => q.type === START_OF[type]);

function hides(sign, eye, other) {
  if (other === sign || Math.abs(other.baseY - sign.baseY) > 1) return false;
  const [dx, dz] = [sign.x - eye.x, sign.z - eye.z];
  const [wx, wz] = [-Math.sin(other.h) * other.w, Math.cos(other.h) * other.w];
  const [qx, qz] = [other.x - wx / 2 - eye.x, other.z - wz / 2 - eye.z];
  const turn = dx * wz - dz * wx;
  const ahead = (qx * wz - qz * wx) / turn;
  const across = (qx * dz - qz * dx) / turn;
  const y = EYE + ahead * (sign.height - EYE);
  return ahead > 0.02 && ahead < 0.98 && across > 0 && across < 1 && Math.abs(y - other.height) < other.hh;
}

function hiddenLooks(placed) {
  const cells = new Map();
  const cell = (x, z) => `${Math.floor(x / SIGHT)} ${Math.floor(z / SIGHT)}`;
  for (const q of placed) cells.set(cell(q.x, q.z), [...(cells.get(cell(q.x, q.z)) || []), q]);
  const around = ({ x, z }) =>
    [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(cell(x + i * SIGHT, z + j * SIGHT)) || []));
  let looks = 0;
  let hidden = 0;
  for (const sign of placed.filter(({ type }) => /^(yield|stop)$/.test(type))) {
    const lane = sign.e.lane[sign.dir > 0 ? 0 : 1];
    const others = lane ? around(sign) : [];
    for (const distance of LOOKS_AT) {
      const s = lane ? lane.project(sign.x, sign.z).s - distance : -1;
      if (s < 0) continue;
      looks++;
      if (others.some((other) => hides(sign, lane.at(s), other))) hidden++;
    }
  }
  return { looks, hidden };
}

function wrongSide() {
  const placed = signsWithTheirStreet();
  const all = placed.filter(
    ({ type }) => !PLATE.test(type) && !STANDS_ALONG_THE_STREET.test(type) && !AT_BOTH_CORNERS.test(type),
  );
  const twoWay = all.filter(({ e }) => !e.oneway && e.core.len >= ROOM_FOR_A_SIGN);
  const byStreet = new Map();
  for (const q of twoWay) byStreet.set(q.e, [...(byStreet.get(q.e) || []), q]);
  const wrong = twoWay.filter((q) => !q.right && !onTheBackOfItsStart(q) && !alsoOnTheRight(q, byStreet.get(q.e)));
  const oneWay = all.filter(({ e, dir }) => e.oneway && dir > 0 && e.core.len >= ROOM_FOR_A_SIGN);
  return { placed, all: twoWay, wrong, oneWay };
}

const where = ({ type, e, x, z }) => `${type} ${e.id} at ${x.toFixed(0)}, ${z.toFixed(0)}`;

for (const { id } of CITIES)
  test(`${id}: every sign stands on the right of its driver, or on both sides, or on the back of the start sign`, () => {
    realTown(id);
    const { placed, all, wrong, oneWay } = wrongSide();
    assert.ok(all.length > 300, `${all.length} signs in two-way streets`);
    assert.equal(
      wrong.length,
      0,
      `${wrong.length} of ${all.length} on the left\n` + wrong.slice(0, 40).map(where).join('\n'),
    );
    const right = oneWay.filter((q) => q.right).length;
    assert.ok(right > 0.85 * oneWay.length, `one-way streets: ${right} of ${oneWay.length} on the right`);
    const { looks, hidden } = hiddenLooks(placed);
    assert.ok(hidden < 0.05 * looks, `${hidden} of ${looks} looks at a give-way or stop sign end at another sign`);
    closeCity();
  });

test('practice towns: every sign stands on the right of its driver', () => {
  for (const seed of [3, 7]) {
    Object.assign(MAP, { city: false, town: undefined, built: false });
    town(seed);
    const { all, wrong } = wrongSide();
    assert.ok(all.length > 50, `${all.length} signs`);
    assert.deepEqual(wrong.map(where), [], `town ${seed}`);
  }
});
