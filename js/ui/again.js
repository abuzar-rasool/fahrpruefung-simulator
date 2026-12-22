import { placesToRetry, retrySpot } from '../core/retry.js';
import { faultTitle } from './faulttitles.js';

const ROUND = { places: [], at: 0 };

export function openRound(ranked) {
  ROUND.places = placesToRetry(ranked);
  ROUND.at = 0;
  return ROUND.places.length;
}

export const roundState = () => ({ at: ROUND.at, of: ROUND.places.length });

export function againLesson(place, at, of) {
  const { de, en } = faultTitle(place.fault);
  const count = of > 1 ? [`Stelle ${at + 1} von ${of}`, `Place ${at + 1} of ${of}`] : ['Diese Stelle', 'This place'];
  return {
    id: 'again',
    again: true,
    code: place.code,
    mode: 'free',
    hud: 'city',
    minutes: 1,
    minDist: retrySpot(place.back).goal,
    needStop: false,
    needInd: false,
    needLook: false,
    icon: '↺',
    de: count[0],
    en: count[1],
    shortDe: count[0],
    shortEn: count[1],
    goalDe: `Hier war es: ${de}. Gleiche Stelle, gleicher Weg.`,
    goalEn: `This is where it happened: ${en}. Same place, same way.`,
    faultDe: de,
    faultEn: en,
    spot: retrySpot(place.back),
  };
}

export function lessonAgain(at) {
  const place = ROUND.places[at];
  if (!place) return null;
  ROUND.at = at;
  return againLesson(place, at, ROUND.places.length);
}
