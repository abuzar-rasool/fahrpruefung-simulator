import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

import { mulberry32 } from '../core/util.js';

export function drawCell(g, image, i, x, y, size) {
  const w = image.width / 2;
  const h = image.height / 2;
  g.drawImage(image, (i % 2) * w + 3, Math.floor(i / 2) * h + 3, w - 6, h - 6, x, y, size, size);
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

const TWIGS = 13;
const NEEDLES = 3;
const LEAF_CALM = 0.24;

function twig(image, i, dark) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  drawCell(g, image, i, 0, 0, 256);
  g.globalCompositeOperation = 'saturation';
  g.fillStyle = `rgba(128, 128, 128, ${LEAF_CALM})`;
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(10, 22, 8, ${dark})`;
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'destination-in';
  drawCell(g, image, i, 0, 0, 256);
  return canvas;
}

function branch(g, image, i, x) {
  const random = mulberry32(i + 1);
  const layers = [0.42, 0.18, 0].map((dark) => twig(image, i, dark));
  g.save();
  g.beginPath();
  g.rect(x + 1, 1, 510, 510);
  g.clip();
  for (let n = 0; n < TWIGS; n++) {
    const layer = Math.min(2, Math.floor((n / TWIGS) * 3));
    const size = 210 + random() * 60;
    const turn = n * 2.4;
    const reach = (512 - size) * 0.5 * Math.sqrt(random()) * (layer ? 0.94 : 0.8);
    g.save();
    g.translate(x + 256 + Math.cos(turn) * reach, 256 + Math.sin(turn) * reach);
    g.rotate((random() - 0.5) * 1.6);
    if (n % 2) g.scale(-1, 1);
    g.drawImage(layers[layer], -size / 2, -size / 2, size, size);
    g.restore();
  }
  g.restore();
}

export function foliage(leaf) {
  const image = new Image();
  image.src = new URL('../../assets/textures/foliage.webp', import.meta.url).href;
  return image.decode().then(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const g = canvas.getContext('2d');
    for (let i = 0; i < NEEDLES; i++) branch(g, image, i, i * 512);
    for (const y of [0, 512]) drawCell(g, image, NEEDLES, NEEDLES * 512, y, 512);
    const atlas = new CanvasTexture(canvas);
    atlas.colorSpace = SRGBColorSpace;
    atlas.anisotropy = 4;
    leaf.map.dispose();
    leaf.map = atlas;
  });
}
