import { GeomBatch } from './road-geom.js';
import { squareLayers } from './road-tiles.js';
import { squareIndex } from './squares.js';

export function plateBuilder(plates) {
  const index = squareIndex(plates);
  const front = new GeomBatch();
  const back = new GeomBatch();
  const sources = [
    ['front', front],
    ['back', back],
  ];
  return {
    has: (key) => index.has(key),
    keys: () => index.keys(),
    *build(key) {
      const square = squareLayers(key, sources);
      for (const plate of index.get(key)) plate.lay(front, back);
      yield;
      square.collect();
      return square.made();
    },
  };
}
