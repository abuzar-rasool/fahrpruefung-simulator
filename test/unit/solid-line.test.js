import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { canChange, permits } from '../../js/core/lane-choice.js';
import { solidLines } from '../../js/core/road-lines.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, exLook, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, laneIndex, updatePlayerNav } from '../../js/sim/traffic.js';
import { GeomBatch } from '../../js/render/road-geom.js';
import { paintRoadLines } from '../../js/render/road-markings.js';
import { DT, putCar, useTown } from '../helpers/district.js';
import { closeCity } from '../helpers/exam-drive.js';

after(closeCity);

const V = 8;
const PLACES = 4;
const LONGEST_DASH = 6.1;
const DASH = 4.1;
const inEveryCity = (name, check) => {
  for (const { id } of CITIES)
    test(`${id}: ${name}`, () => {
      useTown(id);
      check();
    });
};

const sample = (list, places = PLACES) => {
  const step = Math.max(1, Math.floor(list.length / places));
  return list.filter((_, i) => i % step === 0).slice(0, places);
};
const calm = (e) => !e.narrow && !e.lot && !e.bay && !e.bus && e.zebra == null && !e.gaps;
const straight = ({ core }, idx, metres) =>
  Math.abs(idx ? core.turn(0, metres) : core.turn(core.len - metres, core.len)) < 0.1;

function places(kind, longest, length = 60, bend = length) {
  const found = [];
  for (const e of MAP.edgeList) {
    if (!e.core || e.core.len < length) continue;
    for (const idx of e.oneway ? [0] : [0, 1]) {
      if (!calm(e) || !straight(e, idx, bend)) continue;
      const own = solidLines(e).filter((line) => line.kind === kind && line.to - line.from >= longest);
      const line = own.find(({ off }) => kind === 'centre' || e.oneway || (off - (e.mid || 0)) * (idx ? -1 : 1) > 0);
      if (line) found.push({ e, idx, line });
    }
  }
  return sample(found);
}

const beginOf = ({ e, idx, line }) => (idx ? e.core.len - line.to : line.from);
const onTheLine = (place) => Math.max(14, beginOf(place) + 5);

function drive(place, path, { from, seconds, things = [], against = false }) {
  const { e, idx } = place;
  putCar(e, idx, 60, V);
  Object.assign(EX, { t: 60, stillT: 0, turnExitT: 0 });
  const road = !!idx === against ? e.core : e.core.reversed();
  let last = null;
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 20 === 0) for (const look of ['mirror', 'shR', 'shL']) exLook(look);
    const s = from + i * V * DT;
    const d = path(s, i * DT);
    const q = road.at(s);
    const turn = last == null ? 0 : Math.atan((d - last) / (V * DT));
    last = d;
    Object.assign(P, { x: q.x - q.dz * d, z: q.z + q.dx * d, h: Math.atan2(q.dz, q.dx) + turn, v: V, sv: V });
    TR.parked = things;
    updatePlayerNav(P);
    exStep(DT);
  }
  return EX.faults.filter((f) => /^(solid|wrong|wrongway)$/.test(f.code)).map((f) => f.code + f.sev);
}

const offOf = ({ idx, line }) => (idx ? -line.off : line.off);
const swing =
  (from, to, start, metres = 18) =>
  (s) => {
    const w = Math.min(1, Math.max(0, (s - start) / metres));
    return from + (to - from) * w * w * (3 - 2 * w);
  };

function joined(lines) {
  const whole = [];
  for (const { from, to, off } of [...lines].sort((p, q) => p.from - q.from)) {
    const before = whole.find((q) => Math.abs(q.off - off) < 0.05 && from - q.to < 0.05);
    if (before) before.to = Math.max(before.to, to);
    else whole.push({ from, to, off });
  }
  return whole;
}

function paintedLines(e) {
  const batch = new GeomBatch();
  paintRoadLines({ white: batch }, e, e.core);
  const root = batch.pos.length ? Array.from({ length: batch.pos.length / 3 }, (_, i) => i) : [];
  const top = (i) => (root[i] === i ? i : (root[i] = top(root[i])));
  for (let i = 0; i < batch.idx.length; i += 3) for (const k of [1, 2]) root[top(batch.idx[i + k])] = top(batch.idx[i]);
  const strips = new Map();
  for (const i of root.keys()) {
    const at = e.core.project(batch.pos[i * 3], batch.pos[i * 3 + 2]);
    const strip = strips.get(top(i)) || { from: Infinity, to: -Infinity, d: [] };
    strips.set(top(i), {
      from: Math.min(strip.from, at.s),
      to: Math.max(strip.to, at.s),
      d: [...strip.d, at.d],
    });
  }
  return joined(
    [...strips.values()].map(({ from, to, d }) => ({ from, to, off: (Math.min(...d) + Math.max(...d)) / 2 })),
  );
}

inEveryCity('the examiner knows exactly the solid lines that are painted', () => {
  const streets = MAP.edgeList.filter((e) => e.core && !e.cs && e.zebra == null && solidLines(e).length);
  let seen = 0;
  for (const e of sample(streets, 150)) {
    const known = joined(solidLines(e));
    const painted = paintedLines(e);
    const same = (p, { off, from, to }) =>
      Math.abs(p.off - off) < 0.05 &&
      p.from < from + 0.05 &&
      p.from > from - DASH &&
      p.to > to - 0.05 &&
      p.to < to + DASH;
    const long = ({ from, to }) => to - from > LONGEST_DASH;
    for (const line of known)
      assert.ok(
        painted.some((p) => same(p, line)),
        `${e.id}: ${JSON.stringify(line)}`,
      );
    for (const p of painted.filter(long))
      assert.ok(
        known.some((line) => same(p, line)),
        `${e.id}: ${JSON.stringify(p)}`,
      );
    seen += known.length;
  }
  assert.ok(seen > 10);
});

inEveryCity('changing lanes over the solid line before a stop line is a fault, changing before it is none', () => {
  const found = places('lane', 18);
  assert.ok(found.length);
  for (const place of found) {
    const { e, idx } = place;
    const off = offOf(place);
    const begin = beginOf(place);
    const [right, left] = [off + e.lw / 2, off - e.lw / 2];
    const seconds = (e.core.len - 4 - Math.max(11, begin - 25)) / V;
    const run = { from: Math.max(11, begin - 25), seconds };
    const name = `${e.id}/${idx}`;
    assert.deepEqual(drive(place, swing(right, left, begin + 1, 14), run), ['solid2'], name);
    assert.deepEqual(drive(place, swing(right, left, begin - 20), run), [], name + ' in time');
    assert.deepEqual(
      drive(place, () => right, run),
      [],
      name + ' stays in the lane',
    );
  }
});

test('who drives against a one-way street and changes lanes there gets one fault, not two', () => {
  let seen = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const place of places('lane', 18).filter(({ e }) => e.oneway)) {
      const { e, line } = place;
      const path = swing(-line.off - e.lw / 2, -line.off + e.lw / 2, e.core.len - line.to + 4, 12);
      const run = { from: 1, seconds: 3, against: true };
      assert.deepEqual(drive(place, path, run), ['wrongway3'], `${id} ${e.id}`);
      seen++;
    }
  }
  assert.ok(seen > 0);
});

const mappedSolid = (e, dir) => e.carSlots || e.markings?.some((m) => m.dividers?.[dir]?.includes('|'));

inEveryCity('the way of the automatic driver and the other cars changes lanes before it is too late', () => {
  const leads = new Map();
  for (const c of MAP.nodeList.flatMap((n) => n.conns || []))
    if (c.lead && !c.bike && !c.closed && !c.far && c.in.core.len >= 45 && !mappedSolid(c.in, c.inIdx))
      leads.set(c.lead, c);
  for (const [way, c] of leads) {
    const { in: e, inIdx: dir } = c;
    let v = 5.5;
    for (let s = 0; s < way.len - 3; s++) {
      v = Math.min(ms(e.limit) * 0.93, Math.sqrt(v * v + 3));
      const q = way.at(s);
      const { d } = e.poly.project(q.x, q.z);
      const lane = laneIndex(e, dir, dir ? -d : d);
      const metres = way.len - s - 2.5;
      const inTime = permits(e, dir, lane, c) || canChange(e, dir, lane, c, metres, v, -1);
      assert.ok(inTime, `${e.id}/${dir}: still in lane ${lane} with ${metres.toFixed(0)} m to go`);
    }
  }
  assert.ok(leads.size > 0);
});

inEveryCity('a wheel may touch a solid line for a moment, but not stay on it', () => {
  for (const place of places('centre', 60, 70)) {
    const own = offOf(place);
    const lane = own + place.e.lw / 2;
    const onLine = own + 0.55;
    const run = { from: onTheLine(place), seconds: 5 };
    const touch = (_, t) => (t > 1 && t < 2.2 ? onLine : lane);
    assert.deepEqual(drive(place, touch, run), [], place.e.id);
    assert.deepEqual(
      drive(place, () => onLine, run),
      ['solid1'],
      place.e.id,
    );
  }
});

inEveryCity('the solid line in the middle of the road may be crossed only for an obstacle', () => {
  const found = places('centre', 80, 90);
  assert.ok(found.length);
  for (const place of found) {
    const { e, idx } = place;
    const own = offOf(place);
    const lane = own + e.lw / 2;
    const from = onTheLine(place);
    const out = swing(lane, own - 0.9, from + 12);
    const back = swing(0, lane - own + 0.9, from + 38);
    const around = (s) => out(s) + back(s);
    const run = { from, seconds: 7.5 };
    const road = idx ? e.core.reversed() : e.core;
    const block = (metres) => {
      const q = road.at(from + 36);
      const d = own + metres;
      return [
        { type: 'car', x: q.x - q.dz * d, z: q.z + q.dx * d, h: Math.atan2(q.dz, q.dx), len: 4.3, wid: 1.8, v: 0 },
      ];
    };
    assert.deepEqual(drive(place, around, run), ['solid2'], e.id);
    assert.deepEqual(drive(place, around, { ...run, things: block(2.4) }), [], e.id + ' with an obstacle');
    assert.deepEqual(drive(place, around, { ...run, things: block(4.6) }), ['solid2'], e.id + ' with room beside it');
  }
});

inEveryCity('a wide turn into a street is not judged on its first metres', () => {
  for (const place of places('centre', 80, 90).filter((q) => beginOf(q) < 1)) {
    const own = offOf(place);
    const path = swing(own - 0.6, own + place.e.lw / 2, 0, 9);
    assert.deepEqual(drive(place, path, { from: 1, seconds: 4 }), [], place.e.id);
  }
});
