import * as THREE from 'three';
import { GeoB } from './lod2mesh.js';
import { cityDetails } from './city-details.js';
import { STREET } from './street-parts.js';
import { photoPending } from './surfaces.js';

let walls = null;

export function placeWalls(later = false) {
  if (walls) return walls;
  const href = new URL('../../assets/textures/civic.webp', import.meta.url).href;
  if (!later)
    photoPending(new Promise((ok, failed) => (walls = new THREE.TextureLoader().load(href, ok, undefined, failed))));
  else {
    walls = new THREE.Texture();
    STREET.later(async () => {
      walls.image = await new THREE.ImageLoader().loadAsync(href);
      walls.needsUpdate = true;
    });
  }
  walls.colorSpace = THREE.SRGBColorSpace;
  return walls;
}

function label(group, name, w, h, x, y, z, symbol = '') {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.round((1024 * h) / w);
  const ctx = c.getContext('2d');
  ctx.fillStyle = symbol ? '#133354' : '#262925';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const left = symbol ? c.height : 0;
  if (symbol) {
    if (symbol === 'U') {
      ctx.fillStyle = '#00529b';
      ctx.fillRect(left * 0.08, left * 0.08, left * 0.84, left * 0.84);
    } else {
      ctx.fillStyle = '#008852';
      ctx.beginPath();
      ctx.arc(left / 2, left / 2, left * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'white';
    ctx.font = 'bold ' + left * 0.74 + 'px Arial';
    ctx.fillText(symbol, left / 2, left * 0.55);
  }
  ctx.fillStyle = '#fffef6';
  ctx.font = 'bold ' + c.height * 0.57 + 'px Arial';
  ctx.fillText(name, (c.width + left) / 2, c.height * 0.54, c.width - left - 56);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  sign.position.set(x, y, z);
  group.add(sign);
}

export function buildPlaces(scene, town, paving) {
  const { places } = cityDetails(town);
  if (!places.length) return;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79, side: THREE.DoubleSide });
  for (const p of places) {
    const group = new THREE.Group();
    group.position.set(p.x, 0, p.z);
    group.rotation.y = p.angle || 0;
    group.name = p.name;
    const g = new GeoB();
    const point = (x, z, y) => [x, y, z];
    const box = (color, x, y, z, w, h, d) =>
      g.color(color, 1).box(point, x - w / 2, x + w / 2, z - d / 2, z + d / 2, y - h / 2, y + h / 2);
    const steel = 0x465657;
    const trim = 0xd4c9b3;
    const glass = 0x324045;
    function finish(x, y, z, w, h, section) {
      const geo = new THREE.PlaneGeometry(w, h);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, 0.01 + 0.48 * uv.getX(i) + 0.5 * (section % 2), 0.01 + 0.48 * uv.getY(i) + (section < 2 ? 0.5 : 0));
      const wall = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: placeWalls(true), roughness: 0.9 }));
      wall.position.set(x, y, z);
      wall.receiveShadow = true;
      group.add(wall);
    }
    function pave(x, z, w, d) {
      const path = new GeoB();
      const at = (a, b) => [x + (a * w) / 2, 0.143, z + (b * d) / 2];
      path.color(0xbdb6a8, 1).quad(at(-1, -1), at(-1, 1), at(1, 1), at(1, -1), d / 4, w / 4);
      const walk = path.mesh(
        new THREE.MeshLambertMaterial({ map: paving, vertexColors: true, side: THREE.DoubleSide }),
      );
      walk.castShadow = false;
      group.add(walk);
    }
    if (p.kind === 'museum') {
      group.rotation.y += Math.PI;
      finish(0, 6.52, 0.11, 13.55, 13.04, 1);
      for (const side of [-1, 1]) {
        const x = side * 5;
        box(0x986952, x, 6.5, 0.18, 0.52, 13, 0.44);
        for (let j = 0; j < 3; j++) {
          const y = 2.2 + 3.75 * j;
          box(trim, x + side * 0.88, y, 0.19, 1.3, 2.4, 0.22);
          box(glass, x + side * 0.88, y, 0.32, 1.06, 2.13, 0.08);
          box(trim, x + side * 0.88, y, 0.38, 0.06, 2.1, 0.07);
          box(trim, x + side * 0.88, y + 0.36, 0.38, 1.1, 0.08, 0.07);
        }
        box(0x905b44, side * 2.88, 2.84, 0.46, 0.74, 5.68, 0.74);
        for (let j = 0; j < 10; j++) box(0xb78d72, side * 2.88, 0.28 + j * 0.56, 0.51, 0.76, 0.53, 0.77);
      }
      box(glass, 0, 2.8, 0.26, 5.08, 5.6, 0.15);
      for (let j = -2; j <= 2; j++) box(steel, j, 2.8, 0.4, 0.09, 5.6, 0.15);
      for (let j = 1; j <= 2; j++) box(steel, 0, j * 1.72, 0.41, 5.1, 0.12, 0.17);
      for (let i = 0; i < 24; i++) {
        const at = (k, r, d) => [Math.cos((k * Math.PI) / 24) * r, 5.6 + Math.sin((k * Math.PI) / 24) * r, d];
        g.color(i % 2 ? 0xaf7d61 : 0xb88669, 1).quad(
          at(i, 2.5, 0.9),
          at(i, 3.26, 0.9),
          at(i + 1, 3.26, 0.9),
          at(i + 1, 2.5, 0.9),
        );
        g.color(glass, 1).tri([0, 5.6, 0.34], at(i, 2.54, 0.34), at(i + 1, 2.54, 0.34));
      }
      box(0x976f5c, 0, 12.86, 0.34, 13.8, 0.39, 0.62);
      label(group, p.name, 10.6, 0.91, 0, 10.55, 0.55);
      pave(0, 23.7, 7.6, 47.4);
      for (let j = 0; j < 3; j++) box(trim, 0, 0.2 + j * 0.105, 1.6 - j * 0.45, 6.8, 0.16, 0.54);
      for (let j = 0; j < 2; j++) {
        const x = (j ? 1 : -1) * 5.5;
        box(steel, x, 1.77, 37, 1.55, 3.4, 0.32);
        finish(x, 1.77, 37.18, 1.48, 3.32, 3);
        label(group, j ? 'DESIGN' : 'MUSEUM', 1.45, 0.32, x, 1.04, 37.21);
        label(group, 'DLM', 1.5, 0.56, x, 2.92, 37.21);
      }
    } else if (p.kind === 'entrance') {
      const d = p.length || 0;
      if (d) {
        pave(0, 1.1, d + 5, 9);
        box(0x444645, 0, 0.155, 0, d, 0.04, 3.6);
        for (const side of [-1, 1]) {
          box(0xb6b0a7, 0, 0.51, side * 1.84, d, 0.78, 0.28);
          box(steel, 0, 1.12, side * 1.84, d, 0.08, 0.08);
          for (let j = 0; j <= 6; j++) box(steel, d * (j / 6 - 0.5), 1, side * 1.84, 0.045, 0.27, 0.045);
        }
        finish(0, 0.52, 2, d, 0.72, 2);
      }
      const x = d / 2;
      for (const side of [-1, 1]) box(steel, x + side * 1.52, 1.63, 0, 0.09, 3.26, 0.09);
      box(steel, x, 3, 0, 3.46, 0.72, 0.16);
      label(group, p.name, 3.4, 0.67, x, 3, 0.09, p.symbol);
    } else if (p.kind === 'platform') {
      pave(0, -0.8, 21, 8);
      for (const x of [-2.7, 0, 2.7]) box(steel, x, 1.63, 0, 0.1, 3.26, 0.13);
      box(steel, 0, 3.2, 0, 6.4, 0.17, 2.25);
      for (let j = 0; j < 6; j++) box(0x9ca8a7, j - 2.5, 3.31, 0, 0.96, 0.08, 2.15);
      for (const x of [-1.35, 1.35]) {
        for (let j = 0; j < 4; j++) box(0x91694c, x, 0.62, 0.18 + j * 0.12, 2.42, 0.09, 0.1);
        for (const s of [-1, 1]) box(steel, x + s, 0.35, 0.37, 0.09, 0.52, 0.45);
      }
      box(steel, 0, 2.88, 1.05, 2.52, 0.41, 0.07);
      label(group, p.name, 2.48, 0.39, 0, 2.88, 1.09);
    } else if (p.kind === 'plaza') {
      pave(-4, 0, 12, 49);
      pave(20, -14, 9.8, 69);
      box(steel, 19.3, 3.55, -33.9, 3.1, 0.2, 6.1);
      for (const z of [-36.3, -31.5]) {
        box(steel, 19.9, 1.8, z, 0.13, 3.6, 0.13);
        box(steel, 19.3, 3.36, z, 3.1, 0.12, 0.12);
      }
      for (const [x, z, r, y] of [
        [1, -2, 3.25, 4.4],
        [-1.4, 1, 2.4, 3.5],
        [1, 3, 2.75, 4],
      ]) {
        box(trim, x, y / 2, z, 0.24, y, 0.24);
        for (let k = 0; k < 4; k++) {
          const arm = (a, b, h) => [
            x + a + Math.cos((k * Math.PI) / 2) * (h - 1.6) * 0.46,
            h,
            z + b + Math.sin((k * Math.PI) / 2) * (h - 1.6) * 0.46,
          ];
          g.color(trim).box(arm, -0.09, 0.09, -0.09, 0.09, 1.6, y - 0.12);
        }
        for (let j = 0; j < 36; j++) {
          const at = (k, h) => [x + r * Math.cos((k * Math.PI) / 18), h, z + r * Math.sin((k * Math.PI) / 18)];
          g.color(0xece6d9, 1).quad(at(j, y), at(j + 1, y), at(j + 1, y + 0.22), at(j, y + 0.22));
          g.color(j % 9 ? 0xd4cbb4 : 0xf9f6ec, 1).tri([x, y - 0.35, z], at(j, y), at(j + 1, y));
        }
      }
    }
    group.add(g.mesh(mat));
    scene.add(group);
  }
}
