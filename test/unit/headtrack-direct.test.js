import { HT, P, SIM, head, run, reset, ease, D, sh, mir, events, check, rnd } from '../helpers/virtual-head.js';

SIM.opt.htMode = 'direct';
const absMax = (r) => Math.max(Math.abs(r.maxY), Math.abs(r.minY));
for (const side of [1, -1]) {
  const nm = side > 0 ? 'LEFT' : 'RIGHT';
  const want = side > 0 ? 'shL' : 'shR';
  const other = side > 0 ? 'shR' : 'shL';
  const lose = (deg) => {
    if (side > 0) head.loseL = deg * D;
    else head.loseR = -deg * D;
  };
  reset();
  lose(13);
  run(0.35, (t) => {
    head.yaw = ease(0, side * 16 * D, 0.3)(t);
  });
  const r1 = run(0.6);
  run(0.4, (t) => {
    head.yaw = ease(side * 16 * D, 0, 0.3)(t);
  });
  run(1);
  check(nm + ' mirror glance 16 deg, face lost at 13 deg -> no shoulder view', sh().length === 0 && absMax(r1) < 1.2, {
    ev: sh().map((e) => e.look),
    max: +absMax(r1).toFixed(2),
  });
  reset();
  run(0.6, (t) => {
    head.yaw = ease(0, side * 20 * D, 0.5)(t);
  });
  const r2 = run(3);
  run(0.6, (t) => {
    head.yaw = ease(side * 20 * D, 0, 0.5)(t);
  });
  run(1);
  check(
    nm + ' side-road look 20 deg held 3 s -> no shoulder check, view 50..62 deg',
    sh().length === 0 && absMax(r2) < 1.1 && absMax(r2) > 0.85,
    { ev: sh().map((e) => e.look), max: +absMax(r2).toFixed(2) },
  );
  reset();
  head.noise = 1 * D;
  run(0.6, (t) => {
    head.yaw = ease(0, side * 21 * D, 0.5)(t);
  });
  let jump = 0;
  let prev = P.lookYaw;
  run(3, (t) => {
    head.yaw = side * (21 + 2 * Math.sin(t * 9)) * D;
    jump = Math.max(jump, Math.abs(P.lookYaw - prev));
    prev = P.lookYaw;
  });
  run(0.6, (t) => {
    head.yaw = ease(side * 21 * D, 0, 0.5)(t);
  });
  run(1);
  check(
    nm + ' wobble 19..23 deg with noise -> no shoulder check, no big jumps (< 0.06 rad per frame)',
    sh().length === 0 && jump < 0.06,
    { ev: sh().map((e) => e.look), jump: +jump.toFixed(3) },
  );
  reset();
  run(0.3, (t) => {
    head.yaw = ease(0, side * 28 * D, 0.25)(t);
  });
  const r4 = run(0.6);
  run(0.35, (t) => {
    head.yaw = ease(side * 28 * D, 0, 0.3)(t);
  });
  run(0.6);
  check(
    nm + ' shoulder check 28 deg held 0.6 s -> one check, view far round, back after',
    sh().length === 1 && sh()[0].look === want && absMax(r4) > 2 && Math.abs(P.lookYaw) < 0.1,
    { ev: sh().map((e) => e.look), max: +absMax(r4).toFixed(2), end: +P.lookYaw.toFixed(2) },
  );
  reset();
  run(0.2, (t) => {
    head.yaw = ease(0, side * 26 * D, 0.15)(t);
  });
  run(0.3);
  run(0.25, (t) => {
    head.yaw = ease(side * 26 * D, 0, 0.2)(t);
  });
  run(0.8);
  check(
    nm + ' quick check 26 deg for 0.3 s -> counted',
    sh().length === 1 && sh()[0].look === want,
    sh().map((e) => e.look),
  );
  reset();
  run(0.3, (t) => {
    head.yaw = ease(0, side * 26 * D, 0.25)(t);
  });
  let minIn = 9;
  run(2, (t) => {
    head.yaw = side * (23 + 3 * Math.sin(t * 8)) * D;
    if (t > 0.4) minIn = Math.min(minIn, side * P.lookYaw);
  });
  run(0.4, (t) => {
    head.yaw = ease(side * 23 * D, 0, 0.3)(t);
  });
  run(0.8);
  check(
    nm + ' held check, head wobbles 20..26 deg -> one check, view stays round (> 2 rad)',
    sh().length === 1 && minIn > 2,
    { ev: sh().map((e) => e.look), minIn: +minIn.toFixed(2) },
  );
  reset();
  run(0.3, (t) => {
    head.yaw = ease(0, side * 28 * D, 0.25)(t);
  });
  run(0.4);
  const r7 = run(0.8, () => {
    head.yaw = -side * 27 * D;
  });
  run(0.5, () => {
    head.yaw = side * 5 * D;
  });
  run(0.6, () => {
    head.yaw = 0;
  });
  check(
    nm + ' check, then a lasting wrong-side reading -> no check to the other side, view not on the other side',
    !sh().some((e) => e.look === other) && (side > 0 ? r7.minY : -r7.maxY) > -0.3,
    { ev: sh().map((e) => e.look), other: +(side > 0 ? r7.minY : -r7.maxY).toFixed(2) },
  );
  reset();
  run(0.3, (t) => {
    head.yaw = ease(0, side * 28 * D, 0.25)(t);
  });
  run(0.3);
  lose(30);
  head.yaw = side * 60 * D;
  run(1.0);
  const yawAt1 = P.lookYaw;
  run(2.2);
  const yawAt35 = P.lookYaw;
  head.loseL = 9;
  head.loseR = -9;
  run(0.6, (t) => {
    head.yaw = ease(side * 20 * D, 0, 0.4)(t);
  });
  run(0.8);
  check(
    nm + ' face lost in a check: held at 1 s, back ahead by 3.5 s',
    Math.abs(yawAt1) > 2 && Math.abs(yawAt35) < 0.5 && sh().filter((e) => e.look === want).length === 1,
    { at1: +yawAt1.toFixed(2), at35: +yawAt35.toFixed(2), ev: sh().map((e) => e.look) },
  );
}
{
  reset();
  run(0.3, (t) => {
    head.yaw = ease(0, 28 * D, 0.25)(t);
  });
  run(0.4);
  run(0.6, (t) => {
    head.yaw = ease(28 * D, -28 * D, 0.5)(t);
  });
  run(0.4);
  run(0.4, (t) => {
    head.yaw = ease(-28 * D, 0, 0.3)(t);
  });
  run(0.8);
  check(
    'left then right through the centre -> both checks',
    sh()
      .map((e) => e.look)
      .join(',') === 'shL,shR',
    sh().map((e) => e.look),
  );
}
{
  reset();
  run(0.6, (t) => {
    head.yaw = ease(0, 14 * D, 0.4)(t);
  });
  run(0.6);
  const a = P.lookAt;
  run(0.8, (t) => {
    head.yaw = ease(14 * D, 0, 0.4)(t);
  });
  check('14 deg left -> left mirror', a === 'mirrorL' && sh().length === 0, { at: a });
}
{
  reset();
  run(0.8, (t) => {
    head.yaw = ease(0, -17 * D, 0.6)(t);
  });
  run(0.5);
  const a = P.lookAt;
  run(0.8, (t) => {
    head.yaw = ease(-17 * D, 0, 0.5)(t);
  });
  check('17 deg right -> right door mirror', a === 'mirrorR' && sh().length === 0, { at: a });
}
{
  reset();
  run(0.6, (t) => {
    head.yaw = ease(0, -10 * D, 0.4)(t);
    head.pitch = ease(0, 6 * D, 0.4)(t);
  });
  run(0.6);
  const a = P.lookAt;
  run(0.8, (t) => {
    head.yaw = ease(-10 * D, 0, 0.4)(t);
    head.pitch = 0;
  });
  check('10 deg right, slightly up -> interior mirror', a === 'mirror' && sh().length === 0, { at: a });
}
{
  reset();
  head.noise = 5 * D;
  run(1);
  events.length = 0;
  let glance = 0;
  let gl = 0;
  run(300, (t) => {
    head.yaw = 4 * D * Math.sin(t * 0.37) + 1.5 * D * Math.sin(t * 2.1);
    head.pitch = 2 * D * Math.sin(t * 0.8);
    if (t > glance) {
      glance = t + 6 + rnd() * 8;
      gl = rnd() < 0.5 ? 1 : 2;
    }
    const u = glance - t;
    if (u > 5.2) {
      const k = Math.sin(((6 - Math.min(6, Math.max(5.2, u))) / 0.8) * Math.PI);
      if (gl === 1) head.pitch -= 20 * D * k;
      else head.yaw += 8 * D * k;
    }
  });
  check('5 min normal head movement, +-5 deg noise -> 0 shoulder checks', sh().length === 0, {
    shoulder: sh().length,
    mirrors: mir().length,
  });
}
for (const side of [1, -1]) {
  reset();
  run(0.2, (t) => {
    head.yaw = ease(0, side * 25 * D, 0.2)(t);
  });
  run(0.1);
  run(0.25, (t) => {
    head.yaw = ease(side * 25 * D, 0, 0.2)(t);
  });
  run(1);
  check(
    (side > 0 ? 'LEFT' : 'RIGHT') + ' quick shoulder glance, 25 deg held only 0.1 s -> counts as a shoulder check',
    sh().length === 1 && sh()[0].look === (side > 0 ? 'shL' : 'shR'),
    { ev: sh().map((e) => e.look) },
  );
}
{
  reset();
  HT.auto = true;
  run(0.3, (t) => {
    head.yaw = ease(0, 28 * D, 0.25)(t);
  });
  run(4.5);
  const drift = Math.abs(HT.zero?.yaw || 0);
  run(0.4, (t) => {
    head.yaw = ease(28 * D, 0, 0.3)(t);
  });
  run(0.8);
  HT.auto = false;
  check(
    'HT.auto enabled: holding 28 deg shoulder check does not drift zero or flip opposite',
    drift < 3 * D && Math.abs(P.lookYaw) < 0.15 && !sh().some((e) => e.look === 'shR'),
    { driftDeg: +(drift / D).toFixed(1), end: +P.lookYaw.toFixed(2), ev: sh().map((e) => e.look) },
  );
}
