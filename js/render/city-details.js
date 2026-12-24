import { CITY_BY_ID } from '../data/cities.js';
import { marketFrontages } from '../data/offenbach-frontages.js';
import { forecourtTrees, offenbachPlaces } from '../data/offenbach-places.js';

const sets = { market: { places: offenbachPlaces, frontages: marketFrontages, forecourtTrees } };

export function cityDetails(graph, index = {}) {
  const local = sets[CITY_BY_ID[graph.id]?.scenery];
  return {
    places: graph.places ?? local?.places ?? [],
    frontages: index.frontages ?? local?.frontages,
    forecourtTrees: index.forecourtTrees ?? local?.forecourtTrees,
  };
}
