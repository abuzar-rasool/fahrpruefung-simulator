import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY, MAP, START, cityFromSearch, locate, pinTown } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { TR } from '../../js/sim/traffic.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useCity } from '../helpers/fingerprint.js';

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

test('the whole city is laid out as a big town with a city-only exam route near the test centre', () => {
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
      assert.ok(hyp(p.x - start.x, p.z - start.z) < CITY.region, `${st.out} outside the exam region`);
    }
    assert.ok(!MAP.info.route.tags.includes('autobahn'));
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

test('in the city a car past a junction is placed on the one-way street it drives along, not on the one against it', () => {
  try {
    useCity(5);
    const e = MAP.edges.q116;
    const out = MAP.edges.q1977;
    assert.ok(e.oneway && out.oneway && e.nb === out.na);
    const q = out.poly.at(8);
    const h = Math.atan2(q.dz, q.dx);
    assert.equal(locate(q.x, q.z, 0, out, h).e, out);
  } finally {
    close();
  }
});

test('lanes eased into a narrower or split street stay on its carriageway and out of its median', () => {
  try {
    useCity(5);
    for (const id of ['q2583', 'q2586', 'q2650'])
      for (const e of [MAP.edges[id]])
        for (const ln of e.lanes.flat())
          for (let s = 0; s <= ln.len; s += 2) {
            const q = ln.at(s);
            const d = Math.abs(e.poly.project(q.x, q.z).d);
            assert.ok(d <= e.hw - e.lw / 2 + 0.01, `${id} lane at ${d.toFixed(2)} m, kerb at ${e.hw}`);
            assert.ok(d >= e.cs / 2 + e.lw / 2 - 0.01, `${id} lane at ${d.toFixed(2)} m in the median`);
          }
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
