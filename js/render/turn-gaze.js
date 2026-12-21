import { clamp, smooth01 } from '../core/util.js';

export const TURN_GAZE = {
  maxRight: 0.19,
  maxLeft: 0.15,
  yawWeight: 0.28,
  curveWeight: 0.16,
  fovBoost: 2.5,
  tauIn: 0.22,
  tauOut: 0.34,
};

function turnGazeBlocked(input) {
  return !input.enabled || input.reducedMotion || input.headTracking || input.manualLook || input.reversing;
}

export function turnGazeTarget(input) {
  if (turnGazeBlocked(input)) return { yaw: 0, fov: 0 };
  const speed = Math.max(0, input.sv || 0);
  const weight = smooth01((speed - 0.8) / 2.2);
  if (!weight) return { yaw: 0, fov: 0 };
  const yawDrive = (input.yawRate || 0) * TURN_GAZE.yawWeight;
  const curveDrive = (input.curvature || 0) * Math.min(speed, 9) * TURN_GAZE.curveWeight;
  const raw = -(yawDrive + curveDrive) * weight;
  const yaw = clamp(raw, -TURN_GAZE.maxRight, TURN_GAZE.maxLeft);
  const tight = smooth01((Math.abs(input.curvature || 0) - 0.02) / 0.08) * (1 - smooth01((speed - 11) / 7));
  const fov = TURN_GAZE.fovBoost * tight * weight;
  return { yaw, fov };
}

export function turnGazeStep(state, input, dt) {
  if (turnGazeBlocked(input)) {
    state.yaw = 0;
    state.fov = 0;
    return state;
  }
  const stepDt = clamp(dt || 0, 0, 0.1);
  const target = turnGazeTarget(input);
  const tauYaw = Math.abs(target.yaw) > Math.abs(state.yaw) ? TURN_GAZE.tauIn : TURN_GAZE.tauOut;
  const tauFov = target.fov > state.fov ? TURN_GAZE.tauIn : TURN_GAZE.tauOut;
  if (stepDt > 0) {
    state.yaw += (target.yaw - state.yaw) * -Math.expm1(-stepDt / tauYaw);
    state.fov += (target.fov - state.fov) * -Math.expm1(-stepDt / tauFov);
  }
  return state;
}
