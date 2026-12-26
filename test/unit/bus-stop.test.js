import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ordersHazards } from '../../js/core/activities.js';
import { MAP } from '../../js/core/map.js';
import { hyp, ms, wrapPi } from '../../js/core/util.js';
import { decodeCell, runSlice } from '../../js/core/world-cells.js';
import { CITIES, WORLDS } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { bendsForOne, canPullOut, parkBus, stillPullingOut } from '../../js/sim/local-traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { projector } from '../../tools/build_city.js';
import { emptyTraffic } from '../helpers/game.js';
import { realTown, townDir } from '../helpers/real-town.js';

const DT = 1 / 60;
const PER_CITY = 4;
const HALF_CAR = 0.9;
const SIGNALS_FROM = 26;
const LEAVES_BEFORE = 15;
const DEEP_BAY = 4.9;

const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

function busStreets(id) {
  realTown(id);
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], player: null, time: 0, spawnT: Infinity });
  const stops = MAP.edgeList.filter((e) => e.bus && !e.noAI).map((e) => parkBus(TR, e));
  const open = stops.filter((bus) => canPullOut(bus) && bus.lane === 0 && bus.e.lane[1 - bus.idx]);
  return open.sort((a, b) => a.lo0 - b.lo0).map((bus) => bus.e);
}

function isNarrow(e) {
  const { x, z, idx } = parkBus(TR, e);
  const here = e.lane[idx].at(e.lane[idx].project(x, z).s);
  return e.lane[1 - idx].project(here.x, here.z).dist < 3.1;
}

function busAt(e) {
  Object.assign(TR, { veh: [], parked: [] });
  const bus = parkBus(TR, e);
  bus.shift = (SIGNALS_FROM - 12 - (TR.time % 64) + 128) % 64;
  return bus;
}

function carAt(e, idx, s, v) {
  const car = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(car, e, idx, s);
  car.v = v;
  navInfo(car);
  TR.veh = [car];
  return car;
}

function watch(seconds, each) {
  for (let t = 0; t < seconds; t += DT) {
    trafficStep(DT);
    each(t);
  }
}

const drives = (bus) => bus.st === 'go';
const cornersOf = ({ x, z, h, len, wid }) =>
  [-1, 1].flatMap((end) =>
    [-1, 1].map((side) => ({
      x: x + (Math.cos(h) * end * len - Math.sin(h) * side * wid) / 2,
      z: z + (Math.sin(h) * end * len + Math.cos(h) * side * wid) / 2,
    })),
  );

const inBend = (bus) => bendsForOne(bus).some((q) => bus.s > q.from && bus.s < q.to);

test('a bus lets an oncoming car through before it drives into a bend that is too narrow for both', () => {
  let met = 0;
  for (const { id } of CITIES)
    for (const e of busStreets(id)) {
      const bends = bendsForOne(busAt(e)).filter((q) => q.to < e.lane[parkBus(TR, e).idx].len - LEAVES_BEFORE);
      for (const bend of bends)
        for (const later of [-3, -1, 1, 3]) {
          const bus = busAt(e);
          const speed = ms(Math.min(e.limit, 50));
          const { len } = e.lane[1 - bus.idx];
          let car = null;
          let through = false;
          const name = `${id} ${e.id}, ${later} s later`;
          watch(130, () => {
            if (!car && drives(bus) && bus.s > bend.from - 30) {
              const place = len - bend.to - speed * (4 + later);
              if (place < 5 || place > len - 5) return;
              met++;
              car = carAt(e, 1 - bus.idx, place, speed);
            }
            if (!car) return;
            through ||= drives(bus) && bus.s > bend.to;
            assert.equal(contactTime(bus, car), Infinity, `${name}: they touch`);
            const beside = car.e === e && !car.conn && Math.abs(len - car.s - bus.s) < (bus.len + car.len) / 2;
            assert.ok(!drives(bus) || !beside || !inBend(bus), `${name}: both are in the bend`);
          });
          assert.ok(!car || through, `${name}: the bus never gets through`);
        }
    }
  assert.ok(met >= CITIES.length, 'meetings: ' + met);
});

const OFTEN = { least: 0.2, most: 0.5 };
const stopsOn = (edges) => edges.filter((e) => e.bus);
const kinds = (edges) => new Map(stopsOn(edges).map((e) => [e.id, ordersHazards(e)]));
function bothKinds(edges, where) {
  const all = [...kinds(edges).values()];
  const share = all.filter(Boolean).length / all.length;
  assert.ok(share > OFTEN.least && share < OFTEN.most, `${where}: ${share.toFixed(2)} of the stops have hazard lights`);
}

function placesOf(id, edges) {
  const [lat, lon, x0, z0] = JSON.parse(fs.readFileSync(path.join(townDir(id), 'graph.json'), 'utf8')).geo;
  const { back } = projector(lat, lon);
  return stopsOn(edges).map((e) => {
    const { x, z } = e.poly.at(e.bus.s);
    return { ...back(x + x0, z + z0), side: e.bus.side, hazards: ordersHazards(e), name: e.bus.name };
  });
}

test('the practice towns have stops of both kinds, and the same town always has the same kind', () => {
  const kindOf = (seed) => {
    Object.assign(MAP, { town: undefined, city: false, cityOnly: false });
    emptyTraffic(seed);
    return TR.bus.hazardStop;
  };
  const seen = Array.from({ length: 12 }, (_, i) => kindOf(i + 1));
  assert.equal(new Set(seen).size, 2);
  assert.deepEqual(
    seen.map((_, i) => kindOf(i + 1)),
    seen,
  );
});

for (const { id } of WORLDS) {
  const dir = path.join(townDir(id), '..', '..', '..', 'worlds', id);
  const skip = !fs.existsSync(dir) && 'npm run maps does not fetch this map';
  test(`${id}: a stop is of the same kind in every part of the map and on the map of its city`, { skip }, () => {
    const kind = new Map();
    const edges = new Map();
    for (const key of JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8')).keys) {
      const text = fs.readFileSync(path.join(dir, `cell_${key.replace(',', '_')}.txt`), 'utf8');
      if (!text.includes('"bus":')) continue;
      for (const e of stopsOn(runSlice(decodeCell(key, text, null, true), () => true).value.edges)) {
        assert.equal(ordersHazards(e), kind.get(e.id) ?? ordersHazards(e), e.id);
        kind.set(e.id, ordersHazards(e));
        edges.set(e.id, e);
      }
    }
    bothKinds([...edges.values()], id);
    const here = placesOf(id, [...edges.values()]);
    let shared = 0;
    for (const city of CITIES) {
      realTown(city.id);
      for (const stop of placesOf(city.id, MAP.edgeList)) {
        const { to } = projector(stop.lat, stop.lon);
        const same = here.find((other) => {
          const { x, z } = to(other.lat, other.lon);
          return hyp(x, z) < 5 && other.side === stop.side;
        });
        if (!same) continue;
        shared++;
        assert.equal(same.hazards, stop.hazards, `${city.id}: ${stop.name}`);
      }
    }
    assert.ok(shared > 150, 'stops on both maps: ' + shared);
  });
}

for (const { id } of CITIES) {
  test(`${id}: some stops order hazard lights, most do not, and each stop keeps its kind`, () => {
    realTown(id);
    bothKinds(MAP.edgeList, id);
    const first = kinds(MAP.edgeList);
    realTown(id, 2);
    assert.deepEqual(kinds(MAP.edgeList), first);
  });

  test(`${id}: a bus stays at its stop while a car stands beside it`, () => {
    for (const e of evenly(busStreets(id), PER_CITY))
      for (const along of [-7, 0, 7]) {
        const bus = busAt(e);
        const car = carAt(e, bus.idx, bus.s + along, 0);
        const name = `${e.id}, car ${along} m along`;
        watch(6, () => {
          car.v = 0;
          assert.ok(!drives(bus), `${name}: the bus drives off`);
        });
        let went = false;
        watch(20, () => {
          went ||= drives(bus);
          assert.equal(contactTime(bus, car), Infinity, `${name}: they touch`);
        });
        assert.ok(went, `${name}: the bus never drives off`);
      }
  });

  test(`${id}: a bus lets an oncoming car through before it pulls out into a narrow street`, () => {
    let met = 0;
    for (const e of evenly(busStreets(id).filter(isNarrow), PER_CITY))
      for (const seconds of [4, 6, 8]) {
        const bus = busAt(e);
        const speed = ms(Math.min(e.limit, 50));
        const s = e.len - e.trimA - e.trimB - bus.s - speed * seconds;
        if (s < 5) continue;
        met++;
        const car = carAt(e, 1 - bus.idx, s, speed);
        const name = `${e.id}, car ${seconds} s away`;
        watch(16, () => {
          assert.equal(contactTime(bus, car), Infinity, `${name}: they touch`);
          if (!drives(bus) || car.e !== e || car.conn) return;
          assert.ok(e.len - e.trimA - e.trimB - car.s < bus.s, `${name}: the bus drives towards it`);
        });
      }
    assert.ok(met, 'no meeting at all');
  });

  test(`${id}: a car from behind lets a bus out of a deep bay and never stands beside it`, () => {
    const speedOn = (e) => ms(Math.min(e.limit, 50));
    const long = busStreets(id).filter((e) => parkBus(TR, e).s > 7.5 * speedOn(e) + 5);
    assert.ok(long.length, 'no long street with a bus stop');
    for (const e of evenly(long, PER_CITY))
      for (const seconds of [6, 6.5, 7, 7.5]) {
        const bus = Object.assign(busAt(e), { lo: DEEP_BAY, lo0: DEEP_BAY });
        const car = carAt(e, bus.idx, bus.s - speedOn(e) * seconds, speedOn(e));
        const name = `${e.id}, car ${seconds} s away`;
        watch(16, () => {
          assert.equal(contactTime(bus, car), Infinity, `${name}: they touch`);
          if (!drives(bus) || !stillPullingOut(bus) || car.s > bus.s) return;
          assert.ok(bus.s - car.s > (bus.len + car.len) / 2, `${name}: the car is beside the bus`);
          assert.ok(car.acc > -5, `${name}: the car brakes with ${(-car.acc).toFixed(1)} m/s²`);
        });
      }
  });

  test(`${id}: a bus turns smoothly and leaves room for an oncoming car, unless it waits before the bend`, () => {
    for (const e of evenly(busStreets(id), PER_CITY * 5)) {
      const bus = busAt(e);
      const lane = e.lane[1 - bus.idx];
      let before = null;
      let least = Infinity;
      watch(130, () => {
        if (!drives(bus)) {
          before = null;
          return;
        }
        if (before != null) assert.ok(Math.abs(wrapPi(bus.h - before)) < 0.02, `${e.id}: the bus jumps round`);
        before = bus.h;
        if (bus.s > e.lane[bus.idx].len - LEAVES_BEFORE || inBend(bus)) return;
        for (const { x, z } of cornersOf(bus)) {
          const { s, dist } = lane.project(x, z);
          if (s > 0.1 && s < lane.len - 0.1) least = Math.min(least, dist - HALF_CAR);
        }
      });
      assert.ok(least > 0, `${e.id}: ${least.toFixed(2)} m to a car on the other side`);
    }
  });
}
