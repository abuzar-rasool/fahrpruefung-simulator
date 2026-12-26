import * as THREE from 'three';
import { GeomBatch } from './road-geom.js';
import { squareLayers } from './road-tiles.js';
import { squareIndex } from './squares.js';

export const NAME_BACK = 'sn:';
export const backOnly = (plate) => ({ box: plate.box, lay: (front, back) => plate.back(back) });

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

export function nameSheet(types, width) {
  const tall = width / 2;
  const rim = width / 64;
  const across = Math.ceil(Math.sqrt(types.length / 2));
  const cells = new Map(
    types.map((type, k) => [
      type,
      [(k % across) * width + rim, Math.floor(k / across) * tall + rim, width - 2 * rim, tall - 2 * rim],
    ]),
  );
  return { cells, width: across * width, height: Math.ceil(types.length / across) * tall };
}

export function nameBuilder(signs, { art, plateAt, width }) {
  const index = squareIndex(signs.map((sign) => ({ ...sign, box: plateAt(sign.quad, 0, 0, 1, 1).box })));
  const batch = new GeomBatch();
  return {
    has: (key) => index.has(key),
    keys: () => index.keys(),
    *build(key) {
      const here = index.get(key);
      const sheet = nameSheet([...new Set(here.map(({ type }) => type))], width);
      const square = squareLayers(key, [['front', batch]]);
      for (const { type, quad } of here) {
        const [x, y, w, h] = sheet.cells.get(type);
        const [left, right] = [x / sheet.width, (x + w) / sheet.width];
        plateAt(quad, left, 1 - (y + h) / sheet.height, right, 1 - y / sheet.height).front(batch);
      }
      square.collect();
      const [front] = square.made();
      if (!front) return [];
      const canvas = document.createElement('canvas');
      canvas.width = sheet.width;
      canvas.height = sheet.height;
      const picture = canvas.getContext('2d');
      for (const [type, [x, y, w, h]] of sheet.cells) {
        const name = art(type);
        const size = name.canvas.width;
        picture.drawImage(name.canvas, 0, (size * (1 - name.ratio)) / 2, size, size * name.ratio, x, y, w, h);
        yield;
      }
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 16;
      const material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.FrontSide });
      material.userData.envRetro = 1;
      return [{ ...front, material }];
    },
  };
}
