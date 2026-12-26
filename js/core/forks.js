export const CAR = { len: 4.6, half: 0.925, axles: 1.4 };
const FORK = { together: 0.7, step: 0.5, reach: 40, pause: 3, most: 25, keep: 8 };
export const ROOM_BESIDE = 0.6;

export function carAt(lane, s) {
  const front = lane.at(Math.min(lane.len, s + CAR.axles));
  const back = lane.at(Math.max(0, s - CAR.axles));
  const apart = Math.hypot(front.x - back.x, front.z - back.z) || 1;
  return {
    x: (front.x + back.x) / 2,
    z: (front.z + back.z) / 2,
    dx: (front.x - back.x) / apart,
    dz: (front.z - back.z) / apart,
  };
}

const reachAlong = (car, nx, nz) =>
  (CAR.len / 2) * Math.abs(car.dx * nx + car.dz * nz) + CAR.half * Math.abs(car.dx * nz - car.dz * nx);

export function roomBetween(a, b) {
  const [x, z] = [b.x - a.x, b.z - a.z];
  let room = -Infinity;
  for (const { dx, dz } of [a, b])
    for (const [nx, nz] of [
      [dx, dz],
      [-dz, dx],
    ])
      room = Math.max(room, Math.abs(x * nx + z * nz) - reachAlong(a, nx, nz) - reachAlong(b, nx, nz));
  return room;
}

function carsFrom(mouth, lane) {
  const cars = [];
  for (let d = CAR.axles; d <= Math.min(FORK.reach, lane.len - CAR.axles); d += FORK.step)
    cars.push(carAt(lane, mouth === 'end' ? lane.len - d : d));
  return cars;
}

function metresTooClose(incoming, outgoing) {
  const [own, other] = [carsFrom('end', incoming), carsFrom('start', outgoing)];
  const around = Math.ceil((CAR.len + 2 * CAR.half) / FORK.step);
  const close = (k) => {
    for (let q = k; q <= k + around; q++)
      if (
        (own[k] && other[q] && roomBetween(own[k], other[q]) < ROOM_BESIDE) ||
        (own[q] && other[k] && roomBetween(own[q], other[k]) < ROOM_BESIDE)
      )
        return true;
    return false;
  };
  let last = -1;
  for (let k = 0; k < Math.min(own.length, other.length) && k - last <= FORK.pause / FORK.step; k++)
    if (close(k)) last = k;
  return (last + 1) * FORK.step;
}

export function roomAtForks(M, lanesOf, setTrim) {
  for (const n of M.nodeList) {
    if (n.arms.length < 3 || n.type === 'roundabout') continue;
    const wanted = new Map();
    for (const a of n.arms)
      for (const o of n.arms) {
        if (a === o || !a.canIn || !o.canOut || a.d.x * o.d.x + a.d.z * o.d.z < FORK.together) continue;
        const metres = metresTooClose(lanesOf(a.e)[a.inIdx], lanesOf(o.e)[o.outIdx]);
        if (!metres || metres > FORK.most) continue;
        for (const arm of [a, o]) wanted.set(arm, Math.max(metres, wanted.get(arm) || 0));
      }
    for (const [arm, metres] of wanted) {
      const { e } = arm;
      const spare = e.len - e.trimA - e.trimB - FORK.keep;
      if (spare > 0) setTrim(arm, arm.trim + Math.min(metres, spare));
    }
  }
}
