import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, realTown } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { Poly, clamp, wrapPi } from '../../js/core/util.js';
import { onYard } from '../../js/core/kerbs.js';
import { EX, exLook } from '../../js/sim/examiner.js';
import { CAR, P } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { TYRE, kerbContact } from '../../js/sim/kerb.js';

const DT = 1 / 60;
const WHEEL_DEG = 1100;
const judged = (f) => f.sev > 0 && !/^(pull|ind|sh)/.test(f.code);

function startIn(id) {
  MAP.town = id;
  MAP.seed = 1;
  MAP.built = false;
  SIM.opt.wheelDeg = WHEEL_DEG;
  startSimDrive('exam');
  SIM.state = 'drive';
  TR.veh.length = 0;
  TR.peds.length = 0;
  Object.assign(P, { hand: false, gear: 'D', ind: 0 });
  const lot = MAP.edgeList.find((e) => e.lot);
  return { lot, gate: lot.nb };
}

function driveAlong(points, speed) {
  const path = new Poly(points.map((q) => ({ x: q.x, z: q.z })));
  const from = EX.faults.length;
  for (let frame = 0; frame < 90 / DT && SIM.state === 'drive'; frame++) {
    TR.veh.length = 0;
    TR.peds.length = 0;
    const rx = P.x - Math.cos(P.h) * CAR.cRear;
    const rz = P.z - Math.sin(P.h) * CAR.cRear;
    const s = path.project(rx, rz).s;
    if (s > path.len - 2) break;
    const q = path.at(s);
    const side = (rx - q.x) * -q.dz + (rz - q.z) * q.dx;
    const bend = path.turn(Math.max(0, s - 0.5), Math.min(path.len, s + 0.5));
    const k = bend + 1.5 * wrapPi(Math.atan2(q.dz, q.dx) - P.h) - 0.6 * side;
    const wheel = clamp(Math.atan(CAR.L * k) * CAR.ratio, -8.8, 8.8);
    const pad = {
      wheel: true,
      steer: wheel / (((WHEEL_DEG / 2) * Math.PI) / 180),
      gas: clamp((speed - P.v) * 0.6, 0, 1),
      brake: clamp((P.v - speed) * 0.8, 0, 1),
    };
    if (frame % 30 === 0) for (const look of ['mirror', 'shL', 'shR']) exLook(look);
    driveStep(DT, { pad }, null);
  }
  return EX.faults.slice(from).filter(judged);
}

function exitPath(lot, gate, heading, turn) {
  const c = gate.connMap[lot.id].find((k) => !k.bike && k.turn === turn);
  const lane = c.out.lane[c.outIdx];
  const end = lane.at(0);
  const he = Math.atan2(end.dz, end.dx);
  const sweep = wrapPi(he - heading);
  const sg = Math.sign(sweep) || 1;
  const R = 8;
  const cx = end.x - Math.sin(he) * R * sg;
  const cz = end.z + Math.cos(he) * R * sg;
  const arcStart = { x: cx + Math.sin(heading) * R * sg, z: cz - Math.cos(heading) * R * sg };
  const pts = [{ x: P.x, z: P.z }];
  for (let d = 10; d >= 0; d -= 0.5)
    pts.push({ x: arcStart.x - Math.cos(heading) * d, z: arcStart.z - Math.sin(heading) * d });
  for (let i = 1; i <= 60; i++) {
    const h = heading + (sweep * i) / 60;
    pts.push({ x: cx + Math.sin(h) * R * sg, z: cz - Math.cos(h) * R * sg });
  }
  for (let s = 0.5; s < 30; s += 0.5) pts.push(lane.at(s));
  return pts;
}

test('the yard apron of a real test centre is paved ground, and a generated town has no yard', () => {
  for (const id of ['offenbach', 'hanau']) {
    const { lot } = startIn(id);
    const at = lot.poly.at(lot.len / 2);
    assert.ok(onYard(at.x, at.z), id + ': the yard lane lies on the apron');
    for (const poly of realTown().site.apron) {
      const xs = poly.map((q) => q[0]);
      assert.ok(!onYard(Math.max(...xs) + 5, poly[0][1]), id + ': beside the apron is not the yard');
    }
  }
  MAP.town = null;
  MAP.seed = 7;
  MAP.built = false;
  startSimDrive('exam');
  assert.ok(!onYard(P.x, P.z));
});

test('anywhere on the yard apron a tyre is on the road: no kerb, no road edge, no leaving the road', () => {
  for (const id of ['offenbach', 'hanau']) {
    const { lot } = startIn(id);
    let tried = 0;
    for (let s = 10; s < lot.len - 15; s += 6)
      for (const d of [-6, -4, 4, 6]) {
        const p = lot.poly.at(s);
        const x = p.x - p.dz * d;
        const z = p.z + p.dx * d;
        const h = Math.atan2(p.dz, p.dx);
        const corners = [-1, 1].flatMap((sl) =>
          [-1.3, 1.33].map((lon) => ({
            x: x + Math.cos(h) * lon - Math.sin(h) * sl,
            z: z + Math.sin(h) * lon + Math.cos(h) * sl,
          })),
        );
        if (!corners.every((q) => onYard(q.x, q.z))) continue;
        tried++;
        const w = kerbContact({ x, z, h, e: lot, jx: null, loc: { e: lot, s, dist: Math.abs(d) } }, null).worst;
        assert.ok(w.overlap <= 0, `${id} at ${s}/${d}: ${w.kind} ${w.overlap.toFixed(2)}`);
      }
    assert.ok(tried > 4, id + ': too few spots on the apron');
  }
});

test('leaving the Offenbach yard towards the right-hand curve of Rowentastraße and then turning left is clean, from any heading', () => {
  for (const deg of [-55, -40, -25, -10]) {
    const { lot, gate } = startIn('offenbach');
    const faults = driveAlong(exitPath(lot, gate, deg / 57.3, 'left'), 8 / 3.6);
    assert.deepEqual(
      faults.map((f) => f.code + f.sev),
      [],
      `heading ${deg}°`,
    );
    assert.equal(P.e && P.e.street, 'Rowentastraße');
  }
});

test('every way out of the yard along the yard lane is clean, in Offenbach and Hanau', () => {
  for (const id of ['offenbach', 'hanau']) {
    const { lot, gate } = startIn(id);
    for (const c of gate.connMap[lot.id].filter((k) => !k.bike)) {
      startIn(id);
      const s0 = lot.poly.project(P.x, P.z).s;
      const lane = lot.lane[0];
      const pts = [{ x: P.x, z: P.z }];
      for (let s = s0 + 10; s <= lane.len; s += 1) pts.push(lane.at(s));
      for (let s = 0; s <= c.poly.len; s += 0.5) pts.push(c.poly.at(s));
      const out = c.out.lane[c.outIdx];
      for (let s = 0.5; s < 30; s += 0.5) pts.push(out.at(s));
      const faults = driveAlong(pts, 12 / 3.6);
      assert.deepEqual(
        faults.map((f) => f.code + f.sev),
        [],
        `${id} ${c.id}`,
      );
    }
  }
});

test('a car that leaves the apron, or climbs the kerb of the street outside, is still judged', () => {
  const { lot } = startIn('offenbach');
  const outside = { x: 1015, z: 862 };
  assert.ok(!onYard(outside.x, outside.z));
  const p = lot.poly.at(lot.poly.project(outside.x, outside.z).s);
  const pts = [{ x: P.x, z: P.z }, { x: (P.x + outside.x) / 2, z: (P.z + outside.z) / 2 }, outside];
  const off = driveAlong(pts, 8 / 3.6);
  assert.ok(
    off.some((f) => /^(offroad|kerb)/.test(f.code)),
    `no fault on the grass by the gate (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`,
  );
  const street = MAP.edges.q79;
  const s = street.len - street.trimB - 12;
  const q = street.poly.at(s);
  const side = 1;
  const h = Math.atan2(q.dz, q.dx);
  const d = side * (street.hw - TYRE.side + 0.3);
  const w = kerbContact(
    { x: q.x - q.dz * d, z: q.z + q.dx * d, h, e: street, jx: null, loc: { e: street, s, dist: Math.abs(d) } },
    null,
  ).worst;
  assert.ok(w.overlap > 0.2 && w.kind !== 'none', `the kerb of Rowentastraße by the gate: ${w.kind} ${w.overlap}`);
});
