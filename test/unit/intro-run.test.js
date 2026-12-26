import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { Poly, hyp, mulberry32, setRng, wrapPi } from '../../js/core/util.js';
import { LESSON_BY_ID } from '../../js/data/lessons.js';
import { driveStep, jumpToSpot, startSimDrive } from '../../js/sim/drive.js';
import { EX, fadeLevel } from '../../js/sim/examiner.js';
import { INTRO, introStep } from '../../js/sim/intro-run.js';
import { P, playerAction } from '../../js/sim/player.js';
import { STREET } from '../../js/sim/street-events.js';
import { SURPRISE } from '../../js/sim/surprises.js';
import { TR } from '../../js/sim/traffic.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { introAction, introCard } from '../../js/ui/intro-text.js';
import { lessonClear, lessonStart } from '../../js/ui/lesson-run.js';
import { promptDone } from '../../js/ui/prompts.js';
import { driveVerdict } from '../../js/ui/verdict.js';
import { cameraOn } from '../helpers/camera.js';
import { DISTRICTS, useTown } from '../helpers/district.js';
import { town } from '../helpers/game.js';
import { introSpot, learnIntro, sideOfTheLine, startIntro } from '../helpers/intro-learner.js';

const TASKS = 'indL shL gas offL left right lane stop indR shR offR turn'.split(' ');
const STEERING = { steer: 'left', moreL: 'left', moreR: 'right' };
const tasksOf = (log) => log.map(([, task]) => task);

function boxTown(seed) {
  Object.assign(MAP, { town: 'auto', city: false, cityOnly: false, built: false });
  SIM.opt.townStyle = 'auto';
  town(seed);
}

const steps = (seconds, keys, each = () => {}) => {
  for (let k = 0; k < seconds / DT; k++) {
    driveStep(DT, { keySteer: true, ...keys }, () => []);
    each();
  }
};

test('a new player gets through the intro in every city, one thing after the other and without a fault', () => {
  for (const id of ['offenbach', ...DISTRICTS]) {
    useTown(id);
    const { I, seconds, log, faults } = learnIntro();
    assert.ok(I.done, `${id}: ${tasksOf(log).at(-1)}`);
    assert.deepEqual(tasksOf(log), TASKS, id);
    assert.ok(seconds > 30 && seconds < 120, `${id}: ${seconds.toFixed(0)} s`);
    assert.equal(faults, 0, id);
  }
});

test('the intro works on small invented towns, with a manual gearbox and for a slow player who holds keys down', () => {
  for (const seed of [3, 7]) {
    boxTown(seed);
    assert.ok(learnIntro().I.done, 'town ' + seed);
  }
  assert.ok(learnIntro({ trans: 'manual' }).I.done, 'manual gearbox');
  const slow = learnIntro({ delay: 0.7, tap: 0.4 });
  assert.ok(slow.I.done);
  assert.ok(tasksOf(slow.log).length >= TASKS.length);
});

test('the next thing only comes after the player has managed the one before', () => {
  boxTown(3);
  for (const cue of ['indL', 'shL', 'gas', 'offL', 'left', 'right', 'stop', 'indR', 'shR', 'offR']) {
    const { I, log } = learnIntro({
      ignores: [cue],
      watchesRoad: !['offL', 'left', 'right'].includes(cue),
      seconds: 45,
    });
    assert.equal(I.done, false, cue);
    assert.equal(TASKS[Math.max(...tasksOf(log).map((task) => TASKS.indexOf(task)))], cue);
  }
});

test('the car stands at the kerb until the player has signalled and looked over the shoulder', () => {
  for (const use of [() => boxTown(3), () => useTown('offenbach')]) {
    use();
    const { I } = learnIntro({ until: ({ task }) => task === 'gas' });
    assert.equal(P.v, 0);
    assert.ok(P.ind < 0, 'the signal is still on when the car sets off');
    assert.ok(I.off > 0.2 && !SIM.offroad, `${I.off.toFixed(2)} m to the right of the line, on the road`);
    startIntro();
    steps(5, { gas: true });
    assert.deepEqual([INTRO.now.task, P.v], ['indL', 0], 'the gas alone does not move the car');
  }
});

test('a signal that goes off before the shoulder look is asked for again', () => {
  boxTown(3);
  const { I } = learnIntro({ until: ({ task }) => task === 'shL' });
  playerAction('indL');
  steps(0.1, {});
  assert.deepEqual([I.task, I.cue, I.step], ['indL', 'indL', 1]);
  assert.ok(learnIntro().I.done);
});

test('a player who loses the line while setting off sets off again, with signal and looks', () => {
  boxTown(3);
  let slipped = false;
  const { I, log } = learnIntro({
    each: (now) => {
      if (now.task !== 'gas' || slipped || P.v < 2) return;
      slipped = true;
      EX.crash = { de: 'Kollision', en: 'Collision', t: EX.t };
    },
  });
  assert.ok(slipped && I.done);
  assert.deepEqual(tasksOf(log), [...TASKS.slice(0, TASKS.indexOf('gas') + 1), ...TASKS]);
});

test('the mirror is a step of the intro only with the camera, and the step ends when the camera goes off', (t) => {
  t.after(() => cameraOn(false));
  boxTown(3);
  cameraOn();
  const withCamera = learnIntro();
  assert.ok(withCamera.I.done);
  assert.deepEqual(tasksOf(withCamera.log), [TASKS[0], 'mirror', ...TASKS.slice(1)]);

  const { I } = learnIntro({ until: ({ task }) => task === 'mirror' });
  steps(2, {});
  assert.equal(I.task, 'mirror');
  cameraOn(false);
  steps(0.1, {});
  assert.equal(I.task, 'shL');
});

test('running out of road or standing still by itself does not count as braking', () => {
  boxTown(3);
  let stood = 0;
  const { I, log } = learnIntro({
    ignores: ['stop'],
    seconds: 60,
    each: () => {
      if (P.v < 0.05) stood++;
    },
  });
  assert.ok(stood > 0, 'the car was put back and stood still');
  assert.ok(!tasksOf(log).includes('indR'));
  assert.equal(I.done, false);
});

test('turning the wheel of a standing car does not count as steering', () => {
  boxTown(3);
  const { I } = learnIntro({ until: ({ task }) => task === 'left' });
  steps(5, { brake: true });
  assert.equal(P.v, 0);
  steps(0.4, { left: true });
  steps(0.4, { right: true });
  steps(0.4, {});
  assert.equal(I.task, 'left');
});

test('driving backwards is neither speeding up nor following the line', () => {
  boxTown(3);
  for (const goal of ['gas', 'lane']) {
    const { I } = learnIntro({ until: ({ task }) => task === goal });
    Object.assign(P, { sv: -6, v: 6 });
    const before = [I.task, I.inside];
    for (let k = 0; k < 60; k++) introStep(DT);
    assert.deepEqual([I.task, I.inside], before);
  }
});

test('only the brake pedal counts as braking, not the handbrake', () => {
  boxTown(3);
  const ignores = ['stop'];
  const pull = ({ task }) => task === 'stop' && ignores.length && P.v > 5 && !P.hand && playerAction('hand');
  const { I, log } = learnIntro({ ignores, heldGas: false, seconds: 60, each: pull });
  assert.equal(I.task, 'stop');
  assert.ok(!tasksOf(log).includes('indR'));

  let stood = false;
  const pedal = learnIntro({
    ignores,
    heldGas: false,
    each: (now) => {
      pull(now);
      if (now.task !== 'stop' || !P.hand || P.v > 0) return;
      stood = true;
      ignores.length = 0;
    },
  });
  assert.ok(stood, 'the handbrake stopped the car');
  assert.ok(pedal.I.done, 'driving on and braking with the pedal is still possible');
});

test('every press of an analogue brake that stops the car counts, however gentle', () => {
  boxTown(3);
  for (const brake of [0.03, 0.08, 0.1, 0.3]) {
    const { I } = learnIntro({ until: ({ task }) => task === 'stop' });
    let stood = 0;
    steps(20, { pad: { brake } }, () => (stood += P.v < 0.05 ? DT : 0));
    assert.ok(stood > 1, `${brake}: the car stops`);
    assert.deepEqual([I.task, I.again], ['indR', null], `${brake}: and the step is done`);
  }
});

test('switching to the other side does not cancel the indicator, and the prompt names the key of the side that is on', () => {
  boxTown(3);
  let switched = false;
  const asked = new Set();
  const { I } = learnIntro({
    ignores: ['offL', 'offR'],
    seconds: 8,
    each: (now) => {
      if (now.task !== 'offL') return;
      if (!switched) playerAction('indR');
      else asked.add(introAction(now).keys[0]);
      switched = true;
    },
  });
  assert.deepEqual([I.task, P.ind, [...asked]], ['offL', 1, ['indR']]);
});

function ticksOf({ each = () => {}, ...options } = {}) {
  const ticks = [];
  let shown = null;
  learnIntro({
    ...options,
    each: (I) => {
      each(I);
      const lesson = introAction(I);
      if (promptDone(shown, { lesson, fading: !!EX.fade && EX.fade.at == null }))
        ticks.push({ id: shown.id.replace('lesson-', ''), drift: I.done ? 0 : Math.abs(I.drift) });
      shown = lesson;
    },
  });
  return ticks;
}

test('a prompt gets its tick when the thing is managed, not when another prompt takes its place', () => {
  boxTown(3);
  const other = { offL: 'indR', offR: 'indL' };
  let switched = 0;
  const flip = (I) => other[I.cue] && switched++ < 4 && playerAction(other[I.cue]);
  const sides = ticksOf({ ignores: ['offL', 'offR'], seconds: 8, each: flip });
  assert.ok(switched > 4 && !sides.some(({ id }) => other[id]), 'the indicator is still on');

  let pulled = 0;
  const pull = (I) => {
    if (I.task !== 'stop' || P.v <= 5 || P.hand) return;
    playerAction('hand');
    pulled++;
  };
  const handbrake = ticksOf({ ignores: ['stop'], heldGas: false, seconds: 60, each: pull });
  assert.ok(pulled && !handbrake.some(({ id }) => id === 'stop'), 'the brake was not used');

  const managed = new Set();
  for (const delay of [0.4, 0.8])
    for (const { id, drift } of ticksOf({ delay, tap: 0.3 })) {
      managed.add(id);
      if (STEERING[id]) assert.ok(drift < 1, `${id}: the car is on the line again`);
    }
  for (const id of ['indL', 'shL', 'gas', 'offL', 'left', 'right', 'stop', 'indR', 'shR', 'offR', 'slow', 'steer'])
    assert.ok(managed.has(id), id);
});

const SLIPS = {
  'the wrong indicator just before the junction': { key: 'indR', when: (I) => I.room > 0 && I.room < 0.6 },
  'no indicator at the junction': { key: 'indL', when: (I) => I.room > 0 && I.room < 0.6 },
  'the wrong indicator in the junction': { key: 'indR', when: (I) => I.room < -1 },
};
for (const [slip, { key, when }] of Object.entries(SLIPS))
  test(slip + ' leads back to the line, and the turn has to be driven again', () => {
    boxTown(3);
    let slipped = false;
    const tries = new Set();
    let entered = null;
    const { I } = learnIntro({
      each: (now) => {
        if (now.task !== 'turn' || now.done) return;
        if (now.again) tries.add(now.again);
        if (now.room > 0) entered = null;
        else entered ??= [P.ind, EX.look.shL > EX.indSince];
        if (slipped || !when(now)) return;
        slipped = true;
        playerAction(key);
      },
    });
    assert.ok(slipped);
    assert.deepEqual(
      [...tries].map(({ why }) => why).filter((why) => why !== 'junction'),
      ['signal'],
    );
    assert.ok(I.done);
    assert.deepEqual(entered, [-1, true], 'the turn that counts had the left indicator and the look before it');
  });

test('a steering prompt points to the side the line ahead is on, and never to the side the car is already too far on', () => {
  for (const use of [() => useTown('frankfurt'), () => boxTown(3), () => boxTown(7)])
    for (const delay of [0.25, 0.7]) {
      use();
      const shown = new Set();
      let wrong = 0;
      const { I } = learnIntro({
        delay,
        tap: 0.3,
        each: (now) => {
          const side = STEERING[now.cue];
          if (side) shown.add(now.cue);
          wrong = side && sideOfTheLine(now) < 0 !== (side === 'left') ? wrong + DT : 0;
          assert.ok(wrong < 0.5, `${now.cue} at ${now.at.toFixed(1)} m`);
          if (side) assert.ok(!now.helped, 'no prompt while the instructor steers along');
        },
      });
      assert.ok(I.done);
      assert.ok(shown.has('steer'), 'the turn itself is prompted');
    }
});

test('slow players who do what the prompts say get round a wide junction', () => {
  useTown('frankfurt');
  for (const tap of [0.12, 0.3]) assert.ok(learnIntro({ delay: 0.7, tap }).I.done, 'tap ' + tap);
});

test('swerving on the way to the junction does not switch the indicator off, turning does', () => {
  boxTown(7);
  let signals = 0;
  let before = 0;
  const { I } = learnIntro({
    delay: 0.25,
    tap: 0.3,
    each: (now) => {
      if (now.task !== 'turn') return;
      assert.notEqual(now.again?.why, 'signal');
      if (P.ind < 0 && !before) signals++;
      before = P.ind;
    },
  });
  assert.deepEqual([I.done, signals, P.ind], [true, 1, 0]);
});

test('after the turn the car waits until the indicator is off, whichever side is still on', () => {
  boxTown(3);
  for (const side of [-1, 1]) {
    const ignores = ['cancelL', 'cancelR'];
    let waited = 0;
    const { I } = learnIntro({
      ignores,
      each: (now) => {
        if (now.task !== 'turn' || now.at < now.out + 1) return;
        if (!ignores.length) return;
        Object.assign(P, { ind: side, indArm: false });
        if (!now.held) return;
        assert.deepEqual([now.done, now.again, P.v < 0.3, now.at < now.end], [false, null, true, true]);
        assert.deepEqual(introAction(now).keys, [side < 0 ? 'indL' : 'indR']);
        assert.equal(introCard(now).subEn, 'The car waits for you');
        waited += DT;
        if (waited > 5) ignores.length = 0;
      },
    });
    assert.ok(waited > 5, 'side ' + side);
    assert.deepEqual([I.done, P.ind], [true, 0]);
  }
});

test('the car waits at the junction until the player has signalled for 3 s and looked over the shoulder', () => {
  boxTown(3);
  for (const cue of ['turn:indL', 'turn:shL']) {
    let nearest = Infinity;
    const { I } = learnIntro({ ignores: [cue], seconds: 75, each: (now) => (nearest = Math.min(nearest, now.room)) });
    assert.equal(I.task, 'turn', cue);
    assert.equal(I.done, false, cue);
    assert.ok(I.held && P.v < 0.1 && nearest > 2, `${cue}: ${nearest.toFixed(1)} m`);
    assert.equal(cue, 'turn:' + I.cue, 'and the prompt still says what is missing');
  }
});

test('after a crash the car stands on the line again, the same task goes on and no fault is noted', () => {
  boxTown(3);
  const I = startIntro();
  let crashedAt = null;
  const run = learnIntro({
    each: (now, t) => {
      if (now.task === 'lane' && crashedAt == null) {
        crashedAt = t;
        EX.crash = { de: 'Kollision', en: 'Collision', t: EX.t };
      } else if (crashedAt != null && t < crashedAt + 0.1) {
        assert.equal(EX.crash, null, 'no crash screen');
        assert.equal(now.task, 'lane');
        assert.ok(fadeLevel() > 0.8, 'the jump happens in the dark');
      }
    },
  });
  assert.notEqual(INTRO.now, I, 'every start is a new run');
  assert.ok(crashedAt != null && run.I.done);
  assert.equal(run.faults, 0);
});

test('the instructor steers along only after a failed try and only until that thing is managed', () => {
  boxTown(3);
  const helped = new Set();
  const swerves = learnIntro({ delay: 0.5, tap: 0.4, each: (I) => I.helped && helped.add(I.task) });
  assert.ok(swerves.I.done);
  assert.ok(helped.has('lane'), 'a player who holds the key too long needs it');
  assert.ok(!helped.has('stop'));
  const careful = learnIntro({ delay: 0.25, tap: 0.2, each: (I) => assert.equal(I.helped, false) });
  assert.ok(careful.I.done);
});

test('the intro street is empty, and every way out of the intro leads to a normal drive', () => {
  boxTown(3);
  const elsewhere = discoverSpots(MAP).find((s) => s.id === 'zone30');
  const after = (leave) => {
    setRng(mulberry32(5));
    leave();
    return {
      traffic: [TR.density, TR.abGapE, TR.abGapW, TR.pedT],
      cars: [TR.veh.map((v) => [v.type, v.x, v.z]), TR.parked.length],
      street: [STREET.vansLeft, SURPRISE.left],
      examiner: [EX.quiet, EX.roam, EX.started, EX.fade, EX.teleport, EX.crash, EX.plan.length],
      intro: INTRO.now,
    };
  };
  const newDrive = () => startSimDrive('free', true, elsewhere);
  const normal = after(newDrive);
  assert.ok(normal.cars[0].length > 0 && normal.traffic.every((n) => n > 0 && n < 1000));
  assert.ok(normal.street.every((left) => left > 0));

  startIntro();
  steps(20, {});
  assert.deepEqual([TR.veh.length, TR.density, EX.quiet], [0, 0, true]);
  assert.deepEqual(
    after(() => jumpToSpot(elsewhere)),
    normal,
    'another street from the pause',
  );

  startIntro();
  assert.deepEqual(after(newDrive), normal, 'a new drive');

  startIntro();
  lessonClear();
  assert.deepEqual([INTRO.now, EX.quiet], [null, false], 'the result and the home screen');
});

test('a retry that has just begun does not pull the car back once the player drives somewhere else', () => {
  boxTown(3);
  learnIntro({ until: ({ task }) => task === 'left' });
  while (P.v < 5) steps(DT, { gas: true });
  while (!EX.fade) steps(DT, { gas: true, left: true });
  assert.equal(EX.fade.at, null, 'the picture is still going dark');
  assert.ok(jumpToSpot(discoverSpots(MAP).find((s) => s.id === 'zone30')));
  const { x, z } = P;
  steps(3, {}, () => assert.ok(hyp(P.x - x, P.z - z) < 10, 'the car stays in the street that was picked'));
});

const TURNS = ['prio', 'rvl'];
const withoutLeftTurn = () => ({
  ...MAP,
  builtKey: MAP.builtKey + '|without left turn',
  nodeList: MAP.nodeList.filter(({ type }) => !TURNS.includes(type)),
});

const bend = (from, to) => Math.abs(wrapPi(Math.atan2(to.dz, to.dx) - Math.atan2(from.dz, from.dx)));

test('in a town without a simple left turn the intro ends after five steps and does not claim that the player can turn', () => {
  for (const use of [() => boxTown(3), () => useTown('offenbach')]) {
    use();
    const cards = new Set();
    const { I, log } = learnIntro({
      spot: introSpot(withoutLeftTurn()),
      each: (now) => cards.add(introCard(now).subDe),
    });
    assert.ok(I?.done);
    assert.ok(bend(I.points[0], I.points[40]) < 0.06, 'the street is straight from the start');
    assert.deepEqual(tasksOf(log), TASKS.slice(0, -1));
    assert.ok(cards.has('Schritt 1 von 5') && cards.has('Schritt 5 von 5'));
    const result = () => {
      lessonStart(LESSON_BY_ID['first-drive']);
      const summary = { good: 0, light: 0, severe: 0, fatal: 0, verdict: 'pass', cats: {}, time: 60, dist: 300 };
      return driveVerdict({ kind: 'lesson', summary, lesson: SIM.lesson, completed: true });
    };
    const short = result();
    assert.equal(short.state, 'done');
    assert.doesNotMatch(short.reason.join(), /abbiegen|turn/);
    lessonClear();
    startIntro();
    assert.match(result().reason.join(), /abbiegen.*turn/);
    lessonClear();
  }
});

function townOfShortStreets(metres) {
  boxTown(3);
  for (const { lane } of MAP.edgeList) {
    const [full] = lane;
    const points = Array.from({ length: 21 }, (_, k) => full.at(full.len - metres * (1 - k / 20)));
    if (full.len > metres) lane[0] = new Poly(points);
  }
  return { ...withoutLeftTurn(), builtKey: 'streets of ' + metres };
}

test('the intro only starts on a street that is long enough to finish it, otherwise the player drives freely', () => {
  const long = [50, 75, 88, 96, 104, 120, 150].filter((metres) => {
    const spot = introSpot(townOfShortStreets(metres));
    if (startIntro(1, 'auto', spot)) {
      assert.ok(learnIntro({ spot, delay: 0.7, tap: 0.4, seconds: 90 }).I.done, metres + ' m');
      return true;
    }
    steps(4, { gas: true });
    assert.deepEqual([EX.roam, EX.quiet, EX.fade, P.v > 3], [true, false, null, true], metres + ' m: a free drive');
    return false;
  });
  assert.deepEqual(long, [104, 120, 150]);
});
