const GRAVITY = 9.81;
const SUBSTEP = 1 / 240;
const TYRE_OVER_WHEEL = 200000 / 22000;

export const COMPACT = suspension({
  mass: 1250,
  wheelMass: 38,
  front: 1.33,
  rear: -1.3,
  track: 0.76,
  frequency: 1.34,
  damping: 0.3,
  pitchRadius: 1.23,
  rollRadius: 0.63,
  pitchArm: 0.33,
  rollArm: 0.45,
  rollBar: 6000,
  travel: 0.07,
});
export const HEAVY = suspension({
  mass: 11000,
  wheelMass: 420,
  front: 3.4,
  rear: -3.4,
  track: 1,
  frequency: 1.3,
  damping: 0.25,
  pitchRadius: 3.6,
  rollRadius: 0.95,
  pitchArm: 0.8,
  rollArm: 0.9,
  rollBar: 90000,
  travel: 0.09,
});

function suspension({ mass, wheelMass, front, rear, track, frequency, damping, ...rest }) {
  const omega = 2 * Math.PI * frequency;
  const spring = (mass * omega * omega) / 4;
  return {
    mass,
    wheelMass,
    track,
    spring,
    damper: (2 * damping * mass * omega) / 4,
    tyre: spring * TYRE_OVER_WHEEL,
    along: [front, front, rear, rear],
    side: [1, -1, 1, -1],
    pitchInertia: mass * rest.pitchRadius ** 2,
    rollInertia: mass * rest.rollRadius ** 2,
    weight: (mass / 4 + wheelMass) * GRAVITY,
    pitchArm: rest.pitchArm,
    rollArm: rest.rollArm,
    rollBar: rest.rollBar,
    travel: rest.travel,
  };
}

export const newBody = () => ({
  heave: 0,
  pitch: 0,
  roll: 0,
  heaveRate: 0,
  pitchRate: 0,
  rollRate: 0,
  wheels: [0, 0, 0, 0],
  wheelRates: [0, 0, 0, 0],
});

export const newTyres = () => COMPACT.along.map(() => ({ surface: 'asphalt', hit: 0, on: '', time: -1 }));
export const newRide = () => ({ body: newBody(), wheels: null, sideways: 0 });

const FLAT = [0, 0, 0, 0];
const force = [0, 0, 0, 0];
const flat = (_part) => FLAT;

export function bodyStep(body, dt, forward, sideways, car = COMPACT, roadAt = flat) {
  const steps = Math.max(1, Math.round(dt / SUBSTEP));
  const h = dt / steps;
  for (let k = 1; k <= steps; k++) substep(body, h, forward, sideways, car, roadAt(k / steps));
}

function substep(body, h, forward, sideways, car, road) {
  const { along, side, track, wheelMass, travel } = car;
  const { wheels, wheelRates } = body;
  for (let i = 0; i < 4; i++) {
    const up = body.heave + along[i] * body.pitch + side[i] * track * body.roll;
    const rate = body.heaveRate + along[i] * body.pitchRate + side[i] * track * body.rollRate;
    const squeeze = wheels[i] - up;
    const stop = Math.abs(squeeze) > travel ? 5 * car.spring * (squeeze - Math.sign(squeeze) * travel) : 0;
    force[i] = car.spring * squeeze + stop + car.damper * (wheelRates[i] - rate);
  }
  for (let i = 0; i < 4; i += 2) {
    const twist = car.rollBar * (wheels[i] - wheels[i + 1] - 2 * track * body.roll);
    force[i] += twist;
    force[i + 1] -= twist;
  }
  let lift = 0;
  let nose = car.mass * car.pitchArm * forward;
  let lean = car.mass * car.rollArm * sideways;
  for (let i = 0; i < 4; i++) {
    lift += force[i];
    nose += along[i] * force[i];
    lean += side[i] * track * force[i];
    const grip = Math.max(-car.weight, car.tyre * (road[i] - wheels[i]));
    wheelRates[i] += ((grip - force[i]) / wheelMass) * h;
    wheels[i] += wheelRates[i] * h;
  }
  body.heaveRate += (lift / car.mass) * h;
  body.pitchRate += (nose / car.pitchInertia) * h;
  body.rollRate += (lean / car.rollInertia) * h;
  body.heave += body.heaveRate * h;
  body.pitch += body.pitchRate * h;
  body.roll += body.rollRate * h;
}
