import { clamp } from '../core/util.js';

const BASE_SIZE = 768 / 9;
const BASE_SCALE = 0.9;
const GROWTH = 0.008;
const TOUCH_MAX_HEIGHT = 820;

export const HUD_SCALE_MIN = 0.8;
export const HUD_SCALE_MAX = 2.2;

export function hudScale(width, height, touch = false) {
  if (touch && height <= TOUCH_MAX_HEIGHT) return BASE_SCALE;
  const size = Math.min(width / 16, height / 9);
  const scale = size <= BASE_SIZE ? (BASE_SCALE * size) / BASE_SIZE : BASE_SCALE + (size - BASE_SIZE) * GROWTH;
  return Math.round(clamp(scale, HUD_SCALE_MIN, HUD_SCALE_MAX) * 100) / 100;
}

export function feedRoom(viewWidth, cardWidth, beside, scale) {
  const edge = 16;
  if (!beside) return Math.max(0, viewWidth - 2 * edge);
  return Math.max(0, Math.floor(viewWidth / 2 - cardWidth / 2 - edge - 14 * scale));
}
