import { CITY_BY_ID, WORLD_BY_ID } from '../data/cities.js';
import { AREA_BY_ID, PLACE_CITY_BY_ID } from '../data/places.js';

const TRIAL = { on: false };

export function tryWorlds(search) {
  TRIAL.on = /[?&]worlds?\b/.test(search || '');
}

export function worldOf({ city }) {
  const { area } = PLACE_CITY_BY_ID[city];
  return WORLD_BY_ID[area] && (TRIAL.on || AREA_BY_ID[area].connected) ? area : '';
}

export const mapOf = (place) => worldOf(place) || place.pack || '';
export const mapVersion = (id) => (WORLD_BY_ID[id] || CITY_BY_ID[id])?.version;
