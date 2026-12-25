import { CITY_PICTURES } from './city-pictures.js';
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { mulberry32 } from '../core/util.js';
import { rest } from './patient.js';

function drawCell(g, image, i, x, y, size) {
  const w = image.width / 2;
  const h = image.height / 2;
  const edge = w * 0.005;
  g.drawImage(image, (i % 2) * w + edge, Math.floor(i / 2) * h + edge, w - 2 * edge, h - 2 * edge, x, y, size, size);
}

export const LEAF_SCALE = [0.25, 0.4, 0.35, 0.45];

export function leafSpots(scale, random) {
  const n = Math.round(1 / scale) + 1;
  const free = (1 - scale * 1.1) / 2;
  const round = (a, b) => a * Math.sqrt(1 - 0.28 * b * b);
  const spots = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [a, b] = [i, j].map((k) => (2 * k) / (n - 1) - 1);
      const [x, y] = [round(a, b), round(b, a)].map((v) => 0.5 + free * v * (0.9 + 0.1 * random()));
      spots.push({ x, y, turn: (random() - 0.5) * 1.8, side: random() < 0.5 ? -1 : 1, order: random() });
    }
  return spots.sort((p, q) => p.order - q.order);
}

export function smallLeaves(g, draw, x, y, size, scale) {
  const one = document.createElement('canvas');
  one.width = one.height = Math.ceil(size * scale);
  const to = one.getContext('2d');
  to.imageSmoothingQuality = 'high';
  draw(to, one.width);
  g.save();
  g.beginPath();
  g.rect(x + 2, y + 2, size - 4, size - 4);
  g.clip();
  for (const spot of leafSpots(scale, mulberry32(size + Math.round(scale * 100)))) {
    g.save();
    g.translate(x + spot.x * size, y + spot.y * size);
    g.rotate(spot.turn);
    g.scale(spot.side, 1);
    g.drawImage(one, -one.width / 2, -one.width / 2);
    g.restore();
  }
  g.restore();
}

export function fabrics() {
  const textures = Array.from({ length: 4 }, (_, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const g = canvas.getContext('2d');
    g.fillStyle = ['#cdcaca', '#c0bdbb', '#536987', '#77716d'][i];
    g.fillRect(0, 0, 512, 512);
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.flipY = false;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.setScalar(i === 1 ? 3 : 5);
    t.anisotropy = 4;
    return t;
  });
  const image = new Image();
  image.onload = () =>
    textures.forEach((t, i) => {
      drawCell(t.image.getContext('2d'), image, i, 0, 0, 512);
      t.needsUpdate = true;
    });
  image.src = new URL('../../assets/textures/fabrics.webp', import.meta.url).href;
  return textures;
}

export function foliage(leaf) {
  const image = new Image();
  image.src = CITY_PICTURES.foliage;
  return image.decode().then(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const g = canvas.getContext('2d');
    for (const [i, y] of [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [3, 512],
    ]) {
      await rest();
      smallLeaves(g, (to, size) => drawCell(to, image, i, 0, 0, size), i * 512, y, 512, LEAF_SCALE[i]);
    }
    const atlas = new CanvasTexture(canvas);
    atlas.colorSpace = SRGBColorSpace;
    atlas.anisotropy = 4;
    leaf.map.dispose();
    leaf.map = atlas;
  });
}
