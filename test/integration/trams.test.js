import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, WAITS_BEFORE, sigState } from '../../js/core/map.js';
import { TRAM } from '../../js/core/tramways.js';
import { ms, mulberry32 } from '../../js/core/util.js';
import {
  boxGap,
  endNode,
  mkVeh,
  mustWait,
  placeOnLane,
  trafficInit,
  unseen,
  waitingPoint,
} from '../../js/sim/traffic.js';
import { driveStep } from '../../js/sim/drive.js';
import { callPassengers } from '../../js/sim/tram-passengers.js';
import { makeRoomOnTracks, trackPoint, wayOf } from '../../js/sim/trams.js';
import {
  DT,
  P,
  TR,
  TRAMS,
  careful,
  carefulBehind,
  careless,
  clockForTram,
  meetingPlaces,
  openLines,
  passBeside,
  quietDrive,
  sampleOf,
  sendTram,
  stepAll,
  stepTraffic,
  streetStops,
  tracks,
  tramAtStop,
  tramCities,
  useTown,
  widePassages,
} from '../helpers/trams.js';
import { demoFrom } from '../helpers/topic-drive.js';

const cities = tramCities();
const DISTANCES = [30, 60, 80];
const TRAM_CODES = /^tram/;
const about = (faults) => faults.filter((f) => TRAM_CODES.test(f));
const kinds = new Set();

for (const id of cities)
  test(`${id}: a careful driver meets a tram at every kind of place without a fault`, () => {
    useTown(id);
    for (const place of sampleOf(meetingPlaces(), 1)) {
      kinds.add(place.kind);
      for (const metres of DISTANCES) {
        const seen = careful(place, metres, { seconds: 90 });
        const name = `${place.kind} at ${place.key}, tram ${metres} m away`;
        assert.ok(seen.tram, name);
        assert.equal(seen.crash, null, name);
        assert.deepEqual(
          seen.faults.filter((f) => !f.endsWith('1')),
          [],
          name,
        );
        assert.ok(seen.passed, `${name}: gets past`);
      }
    }
  });

const NEAR = 1;
const isCaught = (run) => about(run.faults).some((f) => /^tramrow[23]$/.test(f)) || !!run.crash;
function judge(place, name) {
  const runs = [40, 50, 60, 70, 80].map((metres) => careless(place, metres, { clock: clockForTram(place) }));
  const near = runs.filter((run) => run.taken && run.eta < NEAR);
  for (const run of near) assert.ok(isCaught(run), `${name}: ${run.eta} s before the tram, ${run.faults}`);
  for (const run of runs) if (!run.taken) assert.deepEqual(about(run.faults), [], name);
  return near.length > 0;
}

for (const id of cities)
  test(`${id}: who drives on in front of a tram that has the right of way gets the fault`, () => {
    useTown(id);
    const taken = new Map();
    for (const place of sampleOf(meetingPlaces(), 3)) {
      const name = `${place.kind} at ${place.key}`;
      if (place.m.rule) taken.set(place.kind, judge(place, name) || taken.get(place.kind));
      else
        for (const metres of [40, 60, 80]) {
          const run = careless(place, metres, { clock: clockForTram(place) });
          assert.deepEqual([about(run.faults), run.crash], [[], null], `${name}: the tram waits`);
        }
    }
    for (const [kind, had] of taken) assert.ok(had, `${kind}: a tram has the right of way somewhere`);
  });

test('the places cover turning, priority roads, lights and plain crossings', () => {
  for (const kind of ['prio', 'turn at a light', 'turn without a light', 'no priority sign', 'track across a street'])
    assert.ok(kinds.has(kind), kind);
});

test("a St Andrew's cross on the map gives the tram the right of way", () => {
  let taken = 0;
  for (const id of cities) {
    useTown(id);
    for (const place of sampleOf(meetingPlaces(), 2).filter((q) => !q.m.rule)) {
      place.m.rule = 'cross';
      if (judge(place, `${id} ${place.key}`)) taken++;
      for (const metres of DISTANCES)
        assert.deepEqual(about(careful(place, metres).faults), [], `${id} ${place.key}, tram ${metres} m away`);
      place.m.rule = null;
    }
  }
  assert.ok(taken > 0);
});

for (const id of cities)
  test(`${id}: people get on and off in the street and the driver lets them`, () => {
    useTown(id);
    for (const q of streetStops()) {
      const seen = carefulBehind(q);
      assert.equal(seen.crash, null, q.stop.name);
      assert.ok(seen.crossed > 1, `${q.stop.name}: somebody crosses`);
      assert.ok(seen.passed, `${q.stop.name}: gets past`);
      assert.ok(seen.fastest < ms(10), `${q.stop.name}: ${seen.fastest} m/s beside people`);
      assert.deepEqual(about(seen.faults), [], q.stop.name);
      const at = { line: q.line, s: q.stop.s, e: q.e, room: q.room };
      const codes = [ms(6), ms(16), ms(30)].map((v) => {
        quietDrive(q.e, 0, q.e.len / 2, { v: 0 });
        tramAtStop(q, 3.2);
        return about(passBeside(at, { v, from: 22, metres: v < 2 ? 18 : 45 }).faults);
      });
      assert.deepEqual(codes, [[], ['tramstop2'], ['tramstop3']], q.stop.name);
    }
  });

for (const id of cities)
  test(`${id}: a tram is overtaken on the right`, () => {
    useTown(id);
    for (const w of widePassages()) {
      const pass = (side) => {
        quietDrive(w.e, 0, w.e.len / 2, { v: 0 });
        assert.ok(sendTram(w.line, w.s + 10, 0, 3));
        const { crash, faults } = passBeside(w, { side, v: ms(43), from: 45, metres: 75 });
        assert.equal(crash, null);
        return about(faults);
      };
      assert.deepEqual(pass(null), [], `${w.e.id} on the right`);
      assert.deepEqual(pass(-2.7), ['tramleft2'], `${w.e.id} on the left`);
    }
  });

for (const id of cities)
  test(`${id}: standing on the tracks in a queue holds up the tram`, () => {
    useTown(id);
    const place = meetingPlaces().find((q) => q.m.conn && q.m.rule && !q.m.signals.length);
    if (!place) return;
    const { m, line } = place;
    const stand = (queue) => {
      quietDrive(m.conn.in, m.conn.inIdx, place.from - 4, { v: 0 });
      const t = sendTram(line, m.s0, 60, 6);
      return stepAll(20, (k) => {
        const middle = (m.p0 + m.p1) / 2;
        const q = m.path.at(Math.min(middle, k * DT * 4));
        Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: k * DT * 4 < middle ? 4 : 0, ind: 0 });
        const c = Math.cos(P.h);
        const s = Math.sin(P.h);
        const ahead = { id: 7, type: 'car', x: P.x + c * 7, z: P.z + s * 7, h: P.h, v: 0, len: 4.3, wid: 1.8 };
        return { t, lead: queue ? ahead : null };
      });
    };
    assert.ok(stand(true).faults.includes('tramblock2'), 'a queue is no reason to stop on the tracks');
    assert.ok(!stand(false).faults.includes('tramblock2'));
  });

function watch(seconds, each) {
  for (let k = 0; k < seconds / DT; k++) each(k);
}

for (const id of cities)
  test(`${id}: trams run by themselves, wait for red paths and never touch a car`, () => {
    const run = (seed) => {
      useTown(id, seed);
      const line = tracks().lines.reduce((a, b) => (a.poly.len > b.poly.len ? a : b));
      const p = line.poly.at(line.poly.len / 2);
      Object.assign(P, { x: p.x + 14, z: p.z + 14, v: 0, sv: 0, isPlayer: true, e: null, jx: null, conn: null });
      Object.assign(P, { apNode: null, apConn: null, apDist: 1e9 });
      TR.density = 1;
      TRAMS.drives = seed;
      trafficInit(P);
      const start = new Map();
      const way = [];
      let most = 0;
      watch(100, (k) => {
        stepTraffic();
        if (k % 15) return;
        most = Math.max(most, TRAMS.list.length);
        for (const t of TRAMS.list) {
          if (!start.has(t.id)) start.set(t.id, t.u);
          assert.ok(t.v <= ms(50) + 0.01);
          for (const m of t.mods)
            for (const W of TR.veh)
              if ((W.lv || 0) === m.lv) assert.ok(boxGap(m, W.x, W.z) > 0, `tram ${t.id} touches car ${W.id}`);
          for (const z of t.zones)
            if (z.claimed && z.u0 > t.u && z.u0 - t.u < 1 && t.v > 3)
              for (const m of z.zone.meets)
                if (!m.rule && m.conn && m.signals.length === 1 && k % 60 === 0)
                  assert.match(
                    sigState(m.conn.node, m.conn.in.id, TR.time, m.conn.sigTurn || m.conn.turn),
                    /^r|y/,
                    'the crossing road has no green',
                  );
        }
        way.push(TRAMS.list.map((t) => t.u.toFixed(3)).join());
      });
      const moved = TRAMS.list.some((t) => t.u - start.get(t.id) > 60);
      return { most, moved, way: way.join(' ') };
    };
    const first = run(2);
    assert.ok(first.most >= 1 && first.most <= 4);
    assert.ok(first.moved, 'a tram gets on');
    assert.equal(run(2).way, first.way, 'the same seed gives the same trams');
  });

test('a tram that has taken a crossing keeps other cars out of it', () => {
  const free = (q) => q.kind === 'turn without a light' || q.kind === 'prio';
  useTown(cities.find((id) => (useTown(id), meetingPlaces().some(free))));
  const place = meetingPlaces().find(free);
  const { conn } = place.m;
  quietDrive(conn.in, conn.inIdx, 10, { v: 0 });
  const car = { v: 6, stopped: true, stopT: 0, waitT: 0, id: 1, len: 4.3, isGhost: true };
  assert.equal(mustWait(car, conn.node, conn, 12, DT), 0);
  const t = sendTram(place.line, place.m.s0, 25, 7);
  stepAll(0.5, () => ({ t }));
  assert.ok(t.zones.some((z) => z.zone === place.zone && z.claimed));
  assert.equal(mustWait(car, conn.node, conn, 12, DT), 2);
});

test('the demo drive waits for its left turn in front of the tracks, never on them', () => {
  let waits = 0;
  for (const id of cities) {
    useTown(id);
    const lines = tracks().lines.map((line) => line.poly);
    for (const c of MAP.nodeList.filter((n) => n.type === 'light').flatMap((n) => n.conns)) {
      const metres = waitingPoint(c);
      if (!metres) continue;
      waits++;
      const { x, z } = c.poly.at(metres);
      const room = Math.min(...lines.map((line) => line.project(x, z).dist));
      assert.ok(room > 2.2, `${id} ${c.id}: ${room.toFixed(1)} m beside the track`);
    }
  }
  assert.ok(waits > 20, `only ${waits} places`);
});

test('a car that a situation puts on the tracks takes the place of a tram that nobody sees', () => {
  const atTurn = (q) => !!q.m.conn;
  useTown(cities.find((id) => (useTown(id), meetingPlaces().some(atTurn))));
  const place = meetingPlaces().find(atTurn);
  const { conn } = place.m;
  const staysWhen = ({ learner, car }) => {
    quietDrive(conn.in, conn.inIdx, 10, { v: 0 });
    assert.ok(sendTram(place.line, place.zone.hold, 0, 0));
    const [{ x, z }] = TR.trams;
    Object.assign(P, { x: x + learner, z });
    makeRoomOnTracks(TR, { x: x + car, z });
    return TR.trams.length > 0;
  };
  assert.equal(staysWhen({ learner: 900, car: 0 }), false);
  assert.equal(staysWhen({ learner: 900, car: 200 }), true);
  assert.equal(staysWhen({ learner: 20, car: 0 }), true);
});

const FAST = 11;
const streetsOverTracks = () =>
  openLines()
    .flatMap((line) => line.zones.flatMap((zone) => zone.meets.map((m) => ({ line, zone, m }))))
    .filter(({ m }) => !m.conn && m.p0 > 30 && m.path.len - m.p1 > 14);
function standsOnTracks({ line, zone, m }, beyond) {
  const start = Math.max(4, m.p0 - 45);
  const spot = quietDrive(m.e, m.idx, start, { v: FAST });
  const put = (tail, v, v0f, lane = null) => {
    const w = Object.assign(mkVeh('car'), { v0f, aggr: false });
    placeOnLane(w, m.e, m.idx, tail + w.len / 2);
    const poly = lane || w.poly;
    const { x, z, dx, dz } = poly.at(w.s);
    return Object.assign(w, { poly, x, z, h: Math.atan2(dz, dx), v, after: null });
  };
  const ahead = put(start + 15, FAST, 1);
  const obstacle = put(m.p1 + beyond + ahead.len + 2, 0, 0, ahead.poly);
  const brakesFrom = m.p1 + beyond + ahead.len / 2 - FAST ** 2 / 7;
  TR.veh = [ahead];
  demoFrom(spot);
  const tram = sendTram(line, zone.hold, 70, 0);
  let still = 0;
  for (let t = 0; t < 25 && still < 1; t += DT) {
    tram.v = 0;
    if (TR.veh.length === 1 && (ahead.conn || ahead.s > brakesFrom)) TR.veh.push(obstacle);
    driveStep(DT, { keySteer: false }, null);
    still = t > 4 && P.v < 0.05 ? still + DT : 0;
  }
  const room = wayOf(P, m);
  return still >= 1 && room !== null && room < 0 && room + m.p1 - m.p0 + P.len > 0;
}

test('who follows another car over the tracks waits before them when there is no room behind them', () => {
  const stand = [];
  let places = 0;
  for (const id of cities) {
    useTown(id);
    for (const place of streetsOverTracks()) {
      places++;
      for (const beyond of [0.5, 2.5, 3.5, 4.5])
        if (standsOnTracks(place, beyond)) stand.push(`${id} ${place.m.e.id}: car ahead stops ${beyond} m behind them`);
    }
  }
  assert.deepEqual(stand, []);
  assert.ok(places > 3, `only ${places} places`);
});

const LONG_TRAM = 7 * TRAM.module;
function* crossingsInARow() {
  for (const line of openLines())
    for (const [k, zone] of line.zones.entries()) {
      const later = line.zones.slice(k + 1).map((next) => ({ next, gap: next.hold - zone.s1 }));
      const rest = line.poly.len - zone.s1;
      for (const on of line.next.filter((q) => !q.closed))
        later.push(...on.zones.map((next) => ({ next, gap: rest + next.hold })));
      for (const { next, gap } of later) if (gap < LONG_TRAM) yield { line, zone, next };
    }
}
const redAt = (c, t) => /^r/.test(sigState(c.node, c.in.id, t, c.sigTurn || c.turn));
const steps = Array.from({ length: 240 }, (_, i) => i / 2);
function waysOverBoth({ zone, next }) {
  const atTheLine = next.meets.filter((m) => !m.conn && m.p1 > m.e.lane[m.idx].len - 5);
  const crosses = (c) => zone.byPath.has(c.poly) || zone.byPath.get(c.out.lane[c.outIdx])?.p0 < 10;
  return atTheLine
    .flatMap(({ e, idx }) => (endNode(e, idx).connMap?.[e.id] || []).filter((c) => c.inIdx === idx))
    .filter((c) => !c.bike && !c.closed && c.node.type === 'light' && crosses(c));
}
function tramOver({ line, zone, next }, metres) {
  for (let k = 0; k < 20; k++) {
    TRAMS.list = [];
    const t = sendTram(line, zone.hold, metres, 0);
    if (t && [zone, next].every((z) => t.zones.some((q) => q.zone === z))) return t;
  }
  return null;
}

test('two crossings in a row: a tram does not block the way of the learner who stands on its track at a red light', () => {
  let places = 0;
  for (const id of cities) {
    useTown(id);
    for (const row of crossingsInARow())
      for (const c of waysOverBoth(row)) {
        const lane = c.in.lane[c.inIdx];
        const spot = quietDrive(c.in, c.inIdx, lane.len - 0.5 - P.len / 2, {
          v: 0,
          plan: [{ node: c.node.id, out: c.out.id }],
        });
        demoFrom(spot);
        TR.time = steps.find((t) => [0, 10].every((s) => redAt(c, t + s)));
        const tram = tramOver(row, 2);
        if (!tram) continue;
        places++;
        tram.waited = 38;
        const drive = (seconds, done) => {
          let t = 0;
          for (; t < seconds && !done(); t += DT) driveStep(DT, { keySteer: false }, null);
          return t;
        };
        const stood = drive(120, () => P.e === c.out && !P.jx);
        assert.ok(stood < 90, `${id} ${c.id}: the learner stood for good`);
        const { u } = tram;
        assert.ok(drive(180, () => tram.u > u + 20) < 180, `${id} ${c.id}: the tram stood for good`);
      }
  }
  assert.ok(places > 0, 'no such place');
});

function standsBeforeLine(c, front) {
  const car = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(car, c.in, c.inIdx, 1);
  const poly = c.appr || c.lead || c.in.lane[c.inIdx];
  const s = Math.max(car.len / 2, poly.len - front - car.len / 2);
  const q = poly.at(s);
  return Object.assign(car, { next: c, poly, s, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, after: null });
}
const metres = (from, to) => Array.from({ length: Math.max(0, Math.ceil(to - from)) + 1 }, (_, i) => from + i);
const touches = (body, poly, from, to, room) =>
  metres(from, to).some((s) => {
    const p = poly.at(s);
    return boxGap(body, p.x, p.z) < room;
  });
function* carsOnTheTrack() {
  for (const line of openLines())
    for (const zone of line.zones)
      for (const { e, idx } of zone.meets.filter((m) => !m.conn))
        for (const c of endNode(e, idx).connMap?.[e.id] || [])
          for (const front of [WAITS_BEFORE + (c.back || 0), 0.5]) {
            const isWay = c.inIdx === idx && !c.bike && !c.closed;
            const car = isWay && standsBeforeLine(c, front);
            if (car && touches(car, line.poly, zone.s0, zone.s1, TRAM.wid / 2)) yield { line, zone, c, car };
          }
}

test('a tram that had to stand does not shut in a car that came onto its track', () => {
  const run = (seconds, done) => {
    let t = 0;
    for (; t < seconds && !done(); t += DT) stepTraffic();
    return t;
  };
  const stood = [];
  let places = 0;
  for (const id of cities) {
    useTown(id);
    for (const { line, zone, c, car } of carsOnTheTrack()) {
      quietDrive(c.in, c.inIdx, 10, { v: 0 });
      const tram = tramOver({ line, zone, next: zone }, 6);
      const onItsWay = (m) => touches(m, c.poly, 0, c.poly.len, 1.5);
      if (!tram || tram.mods.some(onItsWay) || (tram.ends && tram.ends < tram.u + 100)) continue;
      const ahead = trackPoint(tram, tram.u + 7);
      Object.assign(P, { x: ahead.x, z: ahead.z, h: Math.atan2(ahead.dz, ahead.dx), e: null, apNode: null });
      tram.waited = 100;
      if (run(60, () => tram.zones.some((q) => q.zone === zone && q.claimed)) >= 60) continue;
      places++;
      if (c.node.type === 'light') TR.time = steps.find((t) => redAt(c, t) && redAt(c, t + 15) && !redAt(c, t + 20));
      TR.veh = [car];
      run(1, () => false);
      P.x += 300;
      if (run(90, () => car.conn || car.e !== c.in) >= 90) stood.push(`${id}: the car on ${c.id}`);
      const { u } = tram;
      if (run(90, () => tram.u > u + 20) >= 90) stood.push(`${id}: the tram before ${c.id}`);
    }
  }
  assert.deepEqual(stood, []);
  assert.ok(places > 10, `only ${places} places`);
});

test('nobody appears in view at a tram stop when the learner sees only one end of it', () => {
  const appeared = [];
  let came = 0;
  for (const id of cities) {
    useTown(id);
    for (const { line, stop, e } of streetStops()) {
      quietDrive(e, 0, 1, { v: 0 });
      const middle = line.poly.at(stop.s);
      for (let degrees = 50; degrees <= 70; degrees += 2)
        for (const way of [1, -1]) {
          const h = Math.atan2(middle.dz, middle.dx) + (way * Math.PI) / 2;
          const look = h + (degrees * Math.PI) / 180;
          Object.assign(P, { x: middle.x - 110 * Math.cos(h), z: middle.z - 110 * Math.sin(h), h: look });
          TR.peds = [];
          callPassengers({ u: 0, passengers: [] }, { ...stop, line, u: 100, front: 100 }, mulberry32(degrees));
          came += TR.peds.length;
          appeared.push(...TR.peds.filter((p) => !unseen(P, p.x, p.z)).map(() => `${id}: ${stop.name}`));
        }
    }
  }
  assert.deepEqual([...new Set(appeared)], []);
  assert.ok(came > 50, `only ${came} passengers`);
});
