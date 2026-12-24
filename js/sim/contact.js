import { wrapPi } from '../core/util.js';

const previous = new WeakMap();
let tick = 0;
function save(car) {
  let pose = previous.get(car);
  if (!pose) {
    pose = {};
    previous.set(car, pose);
  }
  pose.x = car.x;
  pose.z = car.z;
  pose.h = car.h;
  pose.onRoad = car.onRoad;
  pose.tick = tick;
}
export function beginSweep(player, traffic) {
  tick++;
  save(player);
  for (const list of [traffic.veh, traffic.ab, traffic.peds, traffic.trams || []]) {
    for (const car of list) if (Math.abs(car.x - player.x) < 18 && Math.abs(car.z - player.z) < 18) save(car);
  }
  if (traffic.bus) save(traffic.bus);
  return tick;
}

function startOf(body, frame) {
  const start = previous.get(body);
  if (!frame || start?.tick !== frame || Math.abs(start.x - body.x) > 5 || Math.abs(start.z - body.z) > 5) return body;
  return start;
}

export function crossingDuringStep(person, frame) {
  return !person.ball && !!(person.onRoad || startOf(person, frame).onRoad);
}

export function contactTime(p, b, frame) {
  if ((p.lv || 0) !== (b.lv || 0)) return Infinity;
  const fixed = b.hl != null;
  const ped = b.type === 'ped';
  const l = ped ? 0.25 : fixed ? b.hl : b.len / 2;
  const w = ped ? 0.25 : fixed ? b.hw : b.wid / 2;
  if (!(l > 0 && w > 0)) return Infinity;
  const x = b.x - p.x;
  const z = b.z - p.z;
  const reach = l + w + p.len / 2 + p.wid / 2 + 5;
  if (Math.abs(x) > reach || Math.abs(z) > reach) return Infinity;
  const a0 = startOf(p, frame);
  const b0 = startOf(b, frame);
  const x0 = b0.x - a0.x;
  const z0 = b0.z - a0.z;
  const c = Math.cos(p.h);
  const s = Math.sin(p.h);
  const u = ped ? c : fixed ? b.c : Math.cos(b.h);
  const v = ped ? s : fixed ? b.s : Math.sin(b.h);
  const hl = p.len / 2 - 0.045;
  const hw = p.wid / 2 - 0.04;
  let enter = 0;
  let leave = 1;
  function axis(ax, az, corner = 0) {
    const span =
      hl * Math.abs(ax * c + az * s) +
      hw * Math.abs(az * c - ax * s) +
      l * Math.abs(ax * u + az * v) +
      w * Math.abs(az * u - ax * v) -
      corner;
    const d = x0 * ax + z0 * az;
    const delta = (x - x0) * ax + (z - z0) * az;
    if (Math.abs(delta) < 1e-10) return Math.abs(d) < span;
    const a = (-span - d) / delta;
    const b = (span - d) / delta;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    return enter < leave;
  }
  if (!axis(c, s) || !axis(-s, c) || !axis(u, v) || !axis(-v, u)) return Infinity;
  if (!axis(c - s, c + s, 0.18) || !axis(c + s, s - c, 0.18)) return Infinity;
  if (!fixed && !ped && (!axis(u - v, u + v, 0.13) || !axis(u + v, v - u, 0.13))) return Infinity;
  return enter;
}

function moveToContact(p, frame, time) {
  const start = startOf(p, frame);
  if (start === p) return;
  p.x = start.x + (p.x - start.x) * time;
  p.z = start.z + (p.z - start.z) * time;
  if (Number.isFinite(start.h) && Number.isFinite(p.h)) p.h = wrapPi(start.h + wrapPi(p.h - start.h) * time);
}

export function stopAtImpact(p, frame, time, hit) {
  moveToContact(p, frame, time);
  if (hit) moveToContact(hit, frame, time);
  p.v = p.sv = p.acc = p.yawRate = p.driveForce = p.thrEff = p.throttle = 0;
}
