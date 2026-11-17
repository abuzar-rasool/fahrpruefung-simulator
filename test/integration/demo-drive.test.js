'use strict';
// Integration: the demonstration driver (js/autopilot.js) drives complete exams with real traffic and the full examiner
// (js/examiner.js). A careful driver must finish the route with no serious fault and no crash. This exercises the route
// guidance, every junction type, the Autobahn, the special scenarios and the parking task in one go.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../helpers/sim');

const DT = 1 / 60;
// The same sequence as startDrive('demo') and step() in js/main.js, without drawing
function demoExam(seed) {
  const sim = loadScripts(['util', 'map', 'traffic', 'examiner', 'autopilot', 'player'], { FAHR_SEED: seed, INPUT_KEEP: 1 });
  sim.run(`RNG = mulberry32(${seed} * 7919); inputLoadMap(null); buildMap(); TR.density = 1;
    const e = MAP.edges[START.edge], c = e.poly.at(START.s), off = e.hw + 1.15;
    playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
    trafficInit(P); exInit('exam', P); apStart(); P.hand = false; updatePlayerNav(P); P.navEv.length = 0;`);
  // JSON round trip: plain objects of this realm (arrays from the VM fail deepEqual on their prototype)
  return JSON.parse(sim.run(`JSON.stringify((() => {
    for (let i = 0; i < 60 * 1600 && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
      apStep(${DT}, P); P.sv = AP.rev ? -P.v : P.v;
      if (AP.wheel != null) P.wheel += (AP.wheel - P.wheel) * 0.25; else P.wheel += (clamp(P.yawRate / Math.max(P.v, 2) * CAR.L * CAR.ratio, -WHEEL_MAX, WHEEL_MAX) - P.wheel) * 0.2;
      P.waitT = P.v < 0.3 ? P.waitT + ${DT} : 0;
      updatePlayerNav(P); trafficStep(${DT}); exStep(${DT});
      if (EX.teleport) { const T = EX.teleport; EX.teleport = null; playerReset(T.x, T.z, T.h, T.v); updatePlayerNav(P); P.navEv.length = 0; EX.timers = {}; }
    }
    return { phase: EX.phase, t: Math.round(EX.t), km: +(EX.dist / 1000).toFixed(1), crash: EX.crash && EX.crash.en, left: EX.plan.length,
      faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev + '@' + Math.round(f.t) + ' ' + f.en), seen: Object.keys(EX.seen).length };
  })())`));
}

for (const seed of [7, 21, 43051]) {
  test(`demonstration drive, town ${seed}: finishes the whole exam route without a serious fault or a crash`, () => {
    const r = demoExam(seed);
    assert.equal(r.crash, null, 'crash: ' + r.crash);
    assert.equal(r.phase, 'done', `route not finished after ${r.t} s (${r.left} steps left)`);
    assert.ok(r.km > 5, 'route too short: ' + r.km + ' km');
    assert.deepEqual(r.faults.filter((f) => /^[a-zA-Z]+[23]@/.test(f)), [], 'serious faults: ' + r.faults.join(', '));
    assert.ok(r.faults.length <= 1, 'more than one minor fault: ' + r.faults.join(', '));
  });
}
