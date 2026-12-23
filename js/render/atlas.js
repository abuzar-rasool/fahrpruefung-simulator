import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

function drawCell(g, image, i, x, y, size) {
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

export function foliage(leaf) {
  const image = new Image();
  image.src = new URL('../../assets/textures/foliage.webp', import.meta.url).href;
  return image.decode().then(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const g = canvas.getContext('2d');
    for (let i = 0; i < 4; i++) drawCell(g, image, i, i * 512, 0, 512);
    drawCell(g, image, 3, 1536, 512, 512);
    const atlas = new CanvasTexture(canvas);
    atlas.colorSpace = SRGBColorSpace;
    atlas.anisotropy = 4;
    leaf.map.dispose();
    leaf.map = atlas;
  });
}
