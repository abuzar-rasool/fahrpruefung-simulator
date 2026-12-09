import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY, MAP, START, cityFromSearch, locate, pinTown } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { TR } from '../../js/sim/traffic.js';
import { JAM } from '../../js/sim/jam.js';
import { P, playerReset } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useCity } from '../helpers/fingerprint.js';
import { townSoundSites } from '../../js/audio/city.js';

const close = () => {
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
};

test('city mode is asked for with city=1 next to a real town, never for a generated town', () => {
  assert.equal(cityFromSearch('?town=offenbach&city=1'), true);
  assert.equal(cityFromSearch('?town=offenbach'), false);
  const opt = { town: 'auto', townStyle: 'auto' };
  pinTown('?seed=4&city=1', opt);
  assert.equal(MAP.city, false);
  pinTown('?seed=4&town=offenbach&city=1', opt);
  assert.equal(MAP.city, true);
  close();
});

test('the whole city is laid out as a big town with a city-only exam route around the test centre and the planned district', () => {
  try {
    useCity(1);
    assert.ok(MAP.info.city && MAP.info.big);
    assert.ok(MAP.edgeList.length > 2600, `${MAP.edgeList.length} streets`);
    assert.ok(MAP.edgeList.some((e) => e.kind === 'motorway') && MAP.edgeList.some((e) => e.kind === 'ramp'));
    assert.ok(MAP.info.routeOrders <= CITY.orders, `${MAP.info.routeOrders} orders`);
    assert.ok(MAP.info.routeMs > 0);
    const start = MAP.edges[START.edge].poly.at(START.s);
    for (const st of MAP.route) {
      const e = MAP.edges[st.out];
      assert.ok(!['motorway', 'ramp'].includes(e.kind) && !e.private && !e.cut, `${st.out} ${e.kind}`);
      const p = e.poly.at(e.len / 2);
      const area = MAP.role.plan.area;
      const near =
        hyp(p.x - start.x, p.z - start.z) < CITY.region ||
        hyp(p.x - area.x, p.z - area.z) < CITY.picks + CITY.areaRoom ||
        (e.kind !== 'zone' && hyp(p.x - start.x, p.z - start.z) < CITY.countryReach.city);
      assert.ok(near, `${st.out} outside the exam region`);
    }
    assert.ok(!MAP.info.route.tags.includes('autobahn'));
    const plan = MAP.role.plan;
    const at = MAP.route.find((st) => st.node === plan.light);
    assert.equal(at && at.out, plan.out[plan.turn].id, `first signal: planned ${plan.turn}`);
  } finally {
    close();
  }
});

test('the test centre gate sits on the real Rowentastraße, with no second copy of the street', () => {
  try {
    useCity(1);
    const lot = MAP.edges[START.edge];
    const gate = lot.nb;
    const streets = gate.arms.filter((a) => a.e !== lot).map((a) => a.e);
    assert.equal(streets.length, 2);
    assert.ok(streets.every((e) => e.street === 'Rowentastraße' && !e.dead));
    const rowenta = MAP.edgeList.filter((e) => e.street === 'Rowentastraße');
    assert.ok(
      rowenta.every((e) => !e.dead),
      rowenta.map((e) => e.id).join(' '),
    );
  } finally {
    close();
  }
});

test('a minute of a city demonstration drive runs on the city streets without a crash, a serious fault or an Autobahn', () => {
  try {
    useCity(2);
    startSimDrive('demo');
    assert.equal(TR.ab.length, 0);
    for (let k = 0; k < 60 * 60 && AP.on && !EX.crash; k++) driveStep(1 / 60, {}, null);
    assert.ok(AP.on && !EX.crash);
    assert.deepEqual(
      EX.faults.filter((f) => f.sev >= 2).map((f) => f.code),
      [],
    );
    assert.equal(EX.ab.zone, null);
    assert.ok(TR.parkBubble.edges.size > 0);
  } finally {
    close();
  }
});

test('a city with no level crossing never runs a tram, and every city sound sits at a real place', () => {
  try {
    useCity(2);
    startSimDrive('demo');
    assert.ok(!MAP.edgeList.some((e) => e.rail != null));
    const finite = (p) => Number.isFinite(p.x) && Number.isFinite(p.z);
    for (let k = 0; k < 120; k++) {
      TR.time = 50 + k / 6;
      driveStep(1 / 60, {}, null);
      assert.ok(!TR.train.on && finite(TR.train), `tram at ${TR.train.x}, ${TR.train.z}`);
    }
    const sites = townSoundSites(MAP);
    assert.ok(sites.birds.length > 0);
    assert.ok(Object.values(sites).every((list) => list.every(finite)));
  } finally {
    close();
  }
});

test('a city player put down far away finds the streets there lined with parked cars at once', () => {
  try {
    useCity(2);
    startSimDrive('demo');
    const home = { x: P.x, z: P.z };
    const near = (c, r) => Math.hypot(c.x - P.x, c.z - P.z) < r;
    const street = MAP.edgeList.find((e) => {
      const p = e.poly.at(e.len / 2);
      return e.kind === 'zone' && e.sw && !e.dead && e.len > 120 && Math.hypot(p.x - home.x, p.z - home.z) > 1500;
    });
    const p = street.poly.at(street.len / 2);
    playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 0);
    assert.ok(TR.parked.filter((c) => near(c, 400)).length > 20, `${TR.parked.length} parked cars`);
    assert.ok(!TR.parked.some((c) => Math.hypot(c.x - home.x, c.z - home.z) < 100));
  } finally {
    close();
  }
});

const nearPoint = (x, z, r) => MAP.edgeList.filter((e) => [e.na, e.nb].some((n) => Math.hypot(n.x - x, n.z - z) < r));

test('in the city a car on one half of a split carriageway is placed on that half, not on the half against it', () => {
  try {
    useCity(5);
    const halves = nearPoint(690, 548, 60).filter((e) => e.oneway && e.street === 'Odenwaldring');
    const east = halves.find((e) => e.nb.x - e.na.x > 0);
    const west = halves.find((e) => e.nb.x - e.na.x < 0);
    assert.ok(east && west, 'the two one-way halves of the Odenwaldring');
    const q = east.poly.at(Math.min(8, east.len / 2));
    const h = Math.atan2(q.dz, q.dx);
    assert.equal(locate(q.x, q.z, 0, west, h).e, east);
  } finally {
    close();
  }
});

test('lanes of a street that splits into two one-way halves stay on its carriageway and out of its median', () => {
  try {
    useCity(5);
    const splitEnd = (e, n) => n.arms.filter((a) => a.e.oneway && a.e.street === e.street).length === 2;
    const streets = MAP.edgeList.filter(
      (e) => !e.oneway && e.lanes && e.street && [e.na, e.nb].some((n) => n.arms.length === 3 && splitEnd(e, n)),
    );
    assert.ok(streets.length >= 10, `${streets.length} streets`);
    for (const e of streets)
      e.lanes.forEach((ls, idx) =>
        ls.forEach((ln) => {
          for (let s = 0; s <= ln.len; s += 2) {
            const q = ln.at(s);
            const at = e.poly.project(q.x, q.z);
            const end = splitEnd(e, e.na) && e.na.arms.length === 3 ? at.s : e.len - at.s;
            if (end > Math.min(30, e.len / 2)) continue;
            const kerb = e.hw - e.lw / 2;
            const fromDivider = (idx === 0 ? 1 : -1) * (at.d - (e.mid || 0)) - e.cs / 2 - e.lw / 2;
            assert.ok(Math.abs(at.d) <= kerb + 0.01, `${e.id} lane at ${at.d.toFixed(2)} m, kerb at ${e.hw}`);
            assert.ok(fromDivider >= -0.01, `${e.id} lane ${fromDivider.toFixed(2)} m into the centre strip`);
          }
        }),
      );
  } finally {
    close();
  }
});

test('two city drives of one seed in one process run exactly alike once the queue counter starts again', () => {
  const drive = () => {
    JAM.drives = 0;
    useCity(3);
    startSimDrive('demo');
    const poses = [];
    for (let k = 0; k < 60 * 90; k++) {
      driveStep(1 / 60, {}, null);
      if (k % 30 === 0) poses.push([P.x, P.z, TR.veh.length, TR.parked.length]);
    }
    return poses;
  };
  try {
    assert.deepEqual(drive(), drive());
  } finally {
    close();
  }
});
