import { clamp } from '../core/util.js';

const BASE_SIZE = 80;
const GROWTH = 0.008;
const TOUCH_MAX_HEIGHT = 820;

export const HUD_SCALE_MIN = 1;
export const HUD_SCALE_MAX = 2.2;

export function hudScale(width, height, touch = false) {
  if (touch && height <= TOUCH_MAX_HEIGHT) return HUD_SCALE_MIN;
  const size = Math.min(width / 16, height / 9);
  return Math.round(clamp(1 + (size - BASE_SIZE) * GROWTH, HUD_SCALE_MIN, HUD_SCALE_MAX) * 100) / 100;
}
