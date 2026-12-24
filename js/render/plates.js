import * as THREE from 'three';

import { mulberry32 } from '../core/util.js';

const HALF_WIDTH = 0.26;
const HALF_HEIGHT = 0.057;
const COLUMNS = 4;
const ROWS = 8;
const CELL = { w: 256, h: 64, plate: 56 };
const PLATE_CAPACITY = 160;
export const PLATES = COLUMNS * ROWS;

const SPOTS = {
  sedan: { rear: [-2.114, 0.548], front: [2.153, 0.404] },
  gt: { rear: [-2.121, 0.62], front: [2.133, 0.42] },
  hatch: { rear: [-2.139, 0.795], front: [2.154, 0.5] },
  estate: { rear: [-2.143, 0.694], front: [2.154, 0.5] },
  suv: { rear: [-2.146, 0.82], front: [2.155, 0.56] },
  van: { rear: [-2.135, 0.668], front: [2.155, 0.418] },
  vanp: { rear: [-2.131, 0.62], front: [2.148, 0.42] },
};
export const plateSpot = (model, behind) => SPOTS[model]?.[behind ? 'rear' : 'front'];

const OWN = { cars: 3, of: 5 };
const LETTERS = 'ABCDEFGHJKLMNPRTUVWXY';

export function plateTexts([own, ...around]) {
  const random = mulberry32(1956);
  const letter = () => LETTERS[Math.floor(random() * LETTERS.length)];
  return Array.from({ length: PLATES }, (_, i) => {
    const pick = around[Math.floor(random() * around.length)];
    const district = i % OWN.of < OWN.cars || !pick ? own : pick;
    return [district, letter() + letter() + ' 0' + Math.floor(10 + random() * 90)];
  });
}

function drawPlate(g, x, y, district, number) {
  g.fillStyle = '#101418';
  g.fillRect(x, y, CELL.w, CELL.plate);
  g.fillStyle = '#eef1f3';
  g.fillRect(x + 3, y + 3, CELL.w - 6, CELL.plate - 6);
  g.fillStyle = '#12419c';
  g.fillRect(x + 3, y + 3, 24, CELL.plate - 6);
  g.fillStyle = '#f2f4f6';
  g.font = 'bold 18px Arial';
  g.textAlign = 'center';
  g.fillText('D', x + 15, y + 40);
  g.strokeStyle = '#ffd617';
  g.lineWidth = 2;
  g.setLineDash([2, 2.2]);
  g.beginPath();
  g.arc(x + 15, y + 17, 6.5, 0, 7);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#12161a';
  g.font = 'bold 42px Arial';
  const left = x + 34;
  const wide = g.measureText(district).width;
  g.textAlign = 'left';
  g.fillText(district, left, y + 43);
  g.fillText(number, left + wide + 20, y + 43, CELL.w - 60 - wide);
  g.fillStyle = '#7f8d96';
  g.beginPath();
  g.arc(left + wide + 10, y + 18, 6, 0, 7);
  g.arc(left + wide + 10, y + 37, 6, 0, 7);
  g.fill();
}

export function plateTexture(districts) {
  const canvas = document.createElement('canvas');
  canvas.width = CELL.w * COLUMNS;
  canvas.height = CELL.h * ROWS;
  const g = canvas.getContext('2d');
  plateTexts(districts).forEach(([district, number], i) =>
    drawPlate(g, (i % COLUMNS) * CELL.w, Math.floor(i / COLUMNS) * CELL.h, district, number),
  );
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function plateBatch(material) {
  const geometry = new THREE.BufferGeometry();
  const vertices = PLATE_CAPACITY * 4;
  const position = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
  const normal = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(vertices * 2), 2);
  const index = [];
  for (let i = 0; i < vertices; i += 4) index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'plates';
  mesh.frustumCulled = false;
  mesh.visible = false;
  const corner = new THREE.Vector3();
  let used = 0;

  return {
    mesh,
    start() {
      used = 0;
    },
    put(matrix, model, plate, eye) {
      if (used >= PLATE_CAPACITY) return;
      const m = matrix.elements;
      const behind = (eye.x - m[12]) * m[0] + (eye.z - m[14]) * m[2] < 0;
      const spot = plateSpot(model, behind);
      if (!spot) return;
      const side = behind ? 1 : -1;
      const u = (plate % COLUMNS) / COLUMNS;
      const v = 1 - Math.floor(plate / COLUMNS) / ROWS;
      for (let i = 0; i < 4; i++) {
        const right = i & 1;
        const low = i >> 1;
        const at = used * 4 + i;
        corner.set(spot[0], spot[1] + (low ? -HALF_HEIGHT : HALF_HEIGHT), side * (right ? HALF_WIDTH : -HALF_WIDTH));
        corner.applyMatrix4(matrix);
        position.setXYZ(at, corner.x, corner.y, corner.z);
        normal.setXYZ(at, -side * m[0], -side * m[1], -side * m[2]);
        uv.setXY(at, u + right / COLUMNS, v - (low * CELL.plate) / (CELL.h * ROWS));
      }
      used++;
    },
    end() {
      mesh.visible = used > 0;
      geometry.setDrawRange(0, used * 6);
      if (!used) return;
      for (const attr of [position, normal, uv]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, used * 4 * attr.itemSize);
        attr.needsUpdate = true;
      }
    },
  };
}
