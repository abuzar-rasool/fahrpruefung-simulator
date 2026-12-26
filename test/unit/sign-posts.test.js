import test from 'node:test';
import assert from 'node:assert/strict';
import { closureSigns } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { SIGN_IMG } from '../../js/data/signs.js';
import { POST, sharePosts } from '../../js/render/sign-posts.js';
import { PIC_ONLY, streetProps } from '../../js/render/streetprops.js';
import { closeCity } from '../helpers/exam-drive.js';
import { realTown } from '../helpers/real-town.js';

const FEW = 2;
const AUX = /^(zz|sn:|hs:)/;
const SIDE = /^(zz|sn:|hs:|ow_)/;
const SOLO = /^(kinder|wild|bumps|slip|danger|peds|bikewarn|narrowR|works|signals|railwarn|zebra)$/;
const WAIT = /^(stop|yield)$/;
const PRIO = /^(prio|vorfahrt)$/;
const STILL = /^(nostop|nopark|park|halt)$/;
const SKIP_LOOK = /^(sn:|hs:|zz|ow_|dir|exit|bake)/;
const LOOKS = [12, 20, 30, 40];
const SIGHT = 45;
const EYE = 1.25;
const drawn = (type) => !PIC_ONLY.test(type) || type in SIGN_IMG;

function post(x, z, ...signs) {
  const all = signs.map(([type, h, height = 2.4, hh = 0.3]) => ({ type, x, z, h, w: 0.6, hh, height, baseY: 0 }));
  return { pole: { x, z, y: 0, h: all[0].height }, signs: all };
}
function put(...posts) {
  const gone = sharePosts(posts, () => true);
  return {
    poles: posts.map((p) => p.pole).filter((p) => !gone.has(p)),
    signs: posts.flatMap((p) => p.signs).filter((s) => !gone.has(s)),
  };
}

function closePairs(poles) {
  const cells = new Map();
  const pairs = [];
  for (const p of poles) {
    const [i, j] = [Math.floor(p.x), Math.floor(p.z)];
    for (const a of [i - 1, i, i + 1])
      for (const b of [j - 1, j, j + 1])
        for (const q of cells.get(`${a} ${b}`) || [])
          if (Math.hypot(p.x - q.x, p.z - q.z) < POST.apart && Math.abs((p.y || 0) - (q.y || 0)) < POST.level)
            pairs.push(`${p.type} and ${q.type} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    cells.set(`${i} ${j}`, [...(cells.get(`${i} ${j}`) || []), p]);
  }
  return pairs;
}
function hiddenOnPost(signs) {
  const posts = new Map();
  for (const s of signs) {
    const key = `${(s.x + Math.cos(s.h) * POST.behind).toFixed(2)} ${(s.z + Math.sin(s.h) * POST.behind).toFixed(2)}`;
    posts.set(key, [...(posts.get(key) || []), s]);
  }
  return [...posts.values()].flatMap((list) =>
    list.flatMap((a, i) =>
      list
        .slice(i + 1)
        .filter((b) => Math.cos(a.h - b.h) > 0.9 && a.baseY === b.baseY)
        .filter((b) => Math.min(a.height + a.hh, b.height + b.hh) - Math.max(a.height - a.hh, b.height - b.hh) > 0.05)
        .map((b) => `${a.type} and ${b.type} at ${a.x.toFixed(1)},${a.z.toFixed(1)}`),
    ),
  );
}
function badPostRules(signs) {
  const posts = new Map();
  for (const s of signs) {
    if (AUX.test(s.type)) continue;
    const key = `${(s.x + Math.cos(s.h) * POST.behind).toFixed(2)} ${(s.z + Math.sin(s.h) * POST.behind).toFixed(2)} ${Math.round(s.baseY)}`;
    posts.set(key, [...(posts.get(key) || []), s]);
  }
  const bad = [];
  for (const list of posts.values()) {
    for (const a of list) {
      const same = list.filter((b) => Math.cos(a.h - b.h) > 0.5);
      if (same.length > POST.maxSigns) bad.push(`too many (${same.length}) at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      if (same.length === POST.maxSigns && same.filter((b) => !STILL.test(b.type)).length > 1)
        bad.push(`three with >1 moving (${same.map((b) => b.type).join('+')}) at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      if (same.length > 1 && SOLO.test(a.type)) bad.push(`${a.type} shared at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      for (const b of list) {
        if (b === a) continue;
        if (Math.cos(a.h - b.h) > 0.5 && WAIT.test(a.type) && PRIO.test(b.type))
          bad.push(`${a.type} and ${b.type} together at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
        if (!SIDE.test(a.type) && !SIDE.test(b.type) && Math.abs(Math.cos(a.h - b.h)) < 0.85)
          bad.push(`${a.type} and ${b.type} across streets at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      }
    }
  }
  return bad;
}
function hidesFromLane(sign, eye, other) {
  if (other === sign || Math.abs(other.baseY - sign.baseY) > 1.5) return false;
  const [dx, dz] = [sign.x - eye.x, sign.z - eye.z];
  const [wx, wz] = [-Math.sin(other.h) * other.w, Math.cos(other.h) * other.w];
  const [qx, qz] = [other.x - wx / 2 - eye.x, other.z - wz / 2 - eye.z];
  const turn = dx * wz - dz * wx;
  if (Math.abs(turn) < 1e-9) return false;
  const ahead = (qx * wz - qz * wx) / turn;
  const across = (qx * dz - qz * dx) / turn;
  const y = EYE + ahead * (sign.height - EYE);
  return ahead > 0.02 && ahead < 0.985 && across > 0 && across < 1 && Math.abs(y - other.height) < other.hh;
}
function hiddenFromDriver(props) {
  const byPole = new Map();
  const keyOf = (x, z, g) => `${Math.floor(x / g)} ${Math.floor(z / g)}`;
  const near = (map, x, z, g) =>
    [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => map.get(keyOf(x + i * g, z + j * g, g)) || []));
  for (const p of props.poles)
    if (p.kind === 'sign') byPole.set(keyOf(p.x, p.z, 1), [...(byPole.get(keyOf(p.x, p.z, 1)) || []), p]);
  const byCell = new Map();
  for (const s of props.signs) byCell.set(keyOf(s.x, s.z, SIGHT), [...(byCell.get(keyOf(s.x, s.z, SIGHT)) || []), s]);
  let looks = 0;
  let hidden = 0;
  let priorityLooks = 0;
  let priorityHidden = 0;
  for (const sign of props.signs) {
    if (SKIP_LOOK.test(sign.type)) continue;
    const pole = near(byPole, sign.x, sign.z, 1).find(
      (p) => Math.hypot(p.x - sign.x, p.z - sign.z) < 0.12 && Math.abs((p.y || 0) - sign.baseY) < 0.3,
    );
    const edges = [pole?.edge, ...(pole?.shared || []).map((q) => q.edge)]
      .filter(Boolean)
      .map((id) => MAP.edges[id])
      .filter((e) => e?.poly);
    let best = null;
    for (const e of edges) {
      const pr = e.poly.project(sign.x, sign.z);
      const q = e.poly.at(pr.s);
      const c = q.dx * Math.cos(sign.h) + q.dz * Math.sin(sign.h);
      if (Math.abs(c) > 0.85 && (!best || pr.dist < best.dist)) best = { e, idx: c > 0 ? 0 : 1, dist: pr.dist };
    }
    const lane = best?.e.lane?.[best.idx];
    if (!lane) continue;
    const s = lane.project(sign.x, sign.z).s;
    const others = near(byCell, sign.x, sign.z, SIGHT);
    const priority = /^(yield|stop)$/.test(sign.type);
    for (const d of LOOKS) {
      if (s - d < 0) continue;
      looks++;
      if (priority) priorityLooks++;
      if (others.some((other) => hidesFromLane(sign, lane.at(s - d), other))) {
        hidden++;
        if (priority) priorityHidden++;
      }
    }
  }
  return { looks, hidden, priorityLooks, priorityHidden };
}

for (const { id } of CITIES)
  test(`${id}: close signs share one post and do not hide each other`, () => {
    realTown(id);
    const props = streetProps(MAP, { has: drawn, lampProps: true });
    const pairs = closePairs(props.poles.filter((p) => p.kind === 'sign'));
    assert.ok(pairs.length <= FEW, `${pairs.length} pairs\n` + pairs.join('\n'));
    const hidden = hiddenOnPost(props.signs);
    assert.equal(hidden.length, 0, `${hidden.length} hidden\n` + hidden.slice(0, 15).join('\n'));
    const bad = badPostRules(props.signs);
    assert.equal(bad.length, 0, `${bad.length} rule violations\n` + bad.slice(0, 15).join('\n'));
    const sight = hiddenFromDriver(props);
    assert.ok(sight.looks > 500, `${sight.looks} looks`);
    assert.ok(
      sight.hidden < 0.005 * sight.looks,
      `${sight.hidden} of ${sight.looks} looks at a sign end at another sign`,
    );
    assert.ok(
      sight.priorityHidden < 0.005 * sight.priorityLooks,
      `${sight.priorityHidden} of ${sight.priorityLooks} looks at a give-way or stop sign end at another sign`,
    );
    const wantedTurns = closureSigns(MAP).filter((q) => /^must/.test(q.type));
    const drawnTurns = props.signs.filter((s) => /^must/.test(s.type));
    for (const q of wantedTurns)
      assert.ok(
        drawnTurns.some((s) => s.type === q.type && Math.hypot(s.x - q.x, s.z - q.z) < 25),
        `missing ${q.type} on ${q.edge} near ${q.x.toFixed(0)},${q.z.toFixed(0)}`,
      );
    assert.equal(props.plates.length, props.signs.length, 'every sign has its plate');
    closeCity();
  });

test('two different signs for the same driver stand one above the other, the street name on top', () => {
  const { poles, signs } = put(post(0, 0, ['sn:Ring', 0]), post(0.4, 0, ['yield', 0]));
  assert.equal(poles.length, 1);
  const [name, yieldSign] = signs;
  assert.ok(name.height - name.hh >= yieldSign.height + yieldSign.hh);
  assert.equal(name.x, yieldSign.x);
  assert.ok(poles[0].h >= name.height);
});

test('the same sign for the same driver is shown once, for the other direction it stays', () => {
  assert.equal(put(post(0, 0, ['z30', 0]), post(0.4, 0, ['z30', 0])).signs.length, 1);
  const { poles, signs } = put(post(0, 0, ['z30', 0]), post(0.4, 0, ['z30', Math.PI]));
  assert.equal(poles.length, 1);
  assert.equal(signs.length, 2);
  assert.equal(signs[0].height, signs[1].height);
});

test('a priority sign keeps its place and its height, whatever stands next to it', () => {
  for (const type of ['stop', 'yield', 'prio']) {
    const { poles, signs } = put(post(0, 0, ['sn:Ring', 0]), post(0.3, 0, ['l50', 0]), post(0.6, 0, [type, 0]));
    assert.equal(poles.length, 1);
    assert.equal(poles[0].x, 0.6);
    const [name, limit, first] = signs;
    assert.equal(first.height, 2.4);
    assert.ok(limit.height > first.height && name.height > limit.height);
  }
});

test('a sign that finds no room on the nearest post goes to the next post', () => {
  const full = post(0, 0, ['prio', 0], ['l30', 0, 3.1], ['l50', 0, 3.8], ['l60', 0, 4.5]);
  const { poles, signs } = put(full, post(0, 1.2, ['nostop', 0]), post(0, 0.5, ['sn:Ring', 0]));
  assert.equal(poles.length, 2);
  assert.equal(signs.find(({ type }) => type === 'sn:Ring').z, signs.find(({ type }) => type === 'nostop').z);
});

test('an extra plate stays with its sign', () => {
  const { signs } = put(post(0, 0, ['stop', 0]), post(0.4, 0, ['stop', 0], ['zz:100 m', 0, 1.9, 0.15]));
  assert.ok(signs.some((s) => s.type === 'stop' && signs.some((p) => /^zz/.test(p.type) && p.height < s.height)));
});

test('a town sign gets its own place, signs on a bridge and below it stay apart', () => {
  const { poles } = put(post(0, 0, ['yield', 0]), post(0.4, 0, ['ortE', 0]));
  assert.equal(poles.length, 2);
  assert.ok(Math.hypot(poles[0].x - poles[1].x, poles[0].z - poles[1].z) >= POST.apart);
  const above = post(0.4, 0, ['yield', 0]);
  above.pole.y = 5;
  assert.equal(put(post(0, 0, ['yield', 0]), above).poles.length, 2);
});

test('at most three main signs face the same way on one post, while warning, zebra, opposite priority and cross-street signs stay apart', () => {
  const four = put(
    post(0, 0, ['l30', 0]),
    post(0.1, 0, ['nostop', 0]),
    post(0.2, 0, ['nopark', 0]),
    post(0.3, 0, ['park', 0]),
  );
  assert.equal(four.poles.length, 2);
  assert.equal(put(post(0, 0, ['l30', 0]), post(0.1, 0, ['nostop', 0]), post(0.2, 0, ['nopark', 0])).poles.length, 1);
  assert.equal(put(post(0, 0, ['l30', 0]), post(0.1, 0, ['mustR', 0]), post(0.2, 0, ['nostop', 0])).poles.length, 2);
  assert.equal(put(post(0, 0, ['yield', 0]), post(0.3, 0, ['prio', 0])).poles.length, 2);
  assert.equal(put(post(0, 0, ['stop', 0]), post(0.3, 0, ['vorfahrt', 0])).poles.length, 2);
  assert.equal(put(post(0, 0, ['yield', 0]), post(0.3, 0, ['prio', Math.PI])).poles.length, 1);
  for (const solo of ['kinder', 'zebra']) {
    assert.equal(put(post(0, 0, [solo, 0]), post(0.3, 0, ['l30', 0])).poles.length, 2);
    assert.equal(put(post(0, 0, [solo, 0]), post(0.3, 0, ['noentry', Math.PI])).poles.length, 1);
  }
  assert.equal(put(post(0, 0, ['yield', 0]), post(0.3, 0, ['vb', Math.PI / 2])).poles.length, 2);
  assert.equal(put(post(0, 0, ['yield', 0]), post(0.3, 0, ['sn:Ring', Math.PI / 2])).poles.length, 1);
});
