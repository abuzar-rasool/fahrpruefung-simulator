import { CITY_BY_ID, WORLD_BY_ID } from '../data/cities.js';
import { AREA_BY_ID, PLACE_CITY_BY_ID } from '../data/places.js';

const TRIAL = { all: false, id: null };

export function tryWorlds(search) {
  const query = new URLSearchParams(search);
  Object.assign(TRIAL, { all: query.has('worlds'), id: query.get('world') });
}

const opens = (area) => AREA_BY_ID[area].connected || TRIAL.all || TRIAL.id === area;

export function worldOf({ city }) {
  const { area } = PLACE_CITY_BY_ID[city];
  return WORLD_BY_ID[area] && opens(area) ? area : '';
}

export const mapOf = (place) => worldOf(place) || place.pack || '';
export const isOnMap = (place, id) => !!id && [worldOf(place), place.pack].includes(id);
export const mapVersion = (id) => (WORLD_BY_ID[id] || CITY_BY_ID[id])?.version;
