import * as THREE from 'three';
import { illuminanceToScene } from './light.js';
import { MODELS_PROPS } from '../data/models_props.js';
import { TAU, hyp, mulberry32 } from '../core/util.js';
import { MAP, kerbFree, realTown } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import { listGrid, listNear } from '../core/grid.js';
import { addDrive } from '../core/kerbs.js';
import { TR, setKerbCheck } from '../sim/traffic.js';
import { OBST } from '../sim/examiner.js';
import { Batch, VR, W3, vehStyle, wr } from './world.js';
import { clipLine, discGrid, parkLots, partBoxes, polygonSet, roadsClear, yardLamps } from './placement.js';
import { P } from '../sim/player.js';
import { camera, carGroup, scene } from './view.js';

class GeoB {
  constructor() {
    this.useSeed = false;
    this.pos = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
    this.c = new THREE.Color();
    this.sd = [];
    this.seed = 0;
  }
  v(p, u, w) {
    this.pos.push(p[0], p[1], p[2]);
    this.uv.push(u, w);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.sd.push(this.seed);
    return this.n++;
  }
  color(hex, k) {
    this.c.setHex(hex);
    if (k) this.c.multiplyScalar(k);
    return this;
  }
  quad(a, b, c, d, u, w) {
    u = u == null ? 1 : u;
    w = w == null ? 1 : w;
    const i = this.v(a, 0, 0);
    this.v(b, u, 0);
    this.v(c, u, w);
    this.v(d, 0, w);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  quadUV(a, b, c, d, u0, v0, u1, v1) {
    const i = this.v(a, u0, v0);
    this.v(b, u1, v0);
    this.v(c, u1, v1);
    this.v(d, u0, v1);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c) {
    const i = this.v(a, 0, 0);
    this.v(b, 1, 0);
    this.v(c, 0.5, 1);
    this.idx.push(i, i + 1, i + 2);
  }
  box(P, la0, la1, lf0, lf1, y0, y1) {
    const p = (a, f, y) => P(a, f, y);
    this.quad(p(la0, lf1, y0), p(la1, lf1, y0), p(la1, lf1, y1), p(la0, lf1, y1));
    this.quad(p(la1, lf0, y0), p(la0, lf0, y0), p(la0, lf0, y1), p(la1, lf0, y1));
    this.quad(p(la0, lf0, y0), p(la0, lf1, y0), p(la0, lf1, y1), p(la0, lf0, y1));
    this.quad(p(la1, lf1, y0), p(la1, lf0, y0), p(la1, lf0, y1), p(la1, lf1, y1));
    this.quad(p(la0, lf1, y1), p(la1, lf1, y1), p(la1, lf0, y1), p(la0, lf0, y1));
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    if (this.useSeed) g.setAttribute('envSeed', new THREE.Float32BufferAttribute(this.sd, 1));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

function tileTexture(draw, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size || 256;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function delineatorMesh(count) {
  const b = new GeoB();
  const halfWidth = 0.065;
  const halfDepth = 0.038;
  const corners = [
    [-halfDepth, -halfWidth],
    [-halfDepth, halfWidth],
    [halfDepth, halfWidth],
    [halfDepth, -halfWidth],
  ];
  const ring = (height, lean) => corners.map(([x, z]) => [x, height + lean * z, z]);
  const bottom = ring(0, 0);
  const lowerBand = ring(0.63, 0.38);
  const upperBand = ring(0.85, 0.38);
  const cap = ring(1.04, 0.38);
  for (const [low, high, color] of [
    [bottom, lowerBand, 0xe2e2d9],
    [lowerBand, upperBand, 0x242728],
    [upperBand, cap, 0xf0f0e8],
  ]) {
    b.color(color);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      b.quad(low[i], low[j], high[j], high[i]);
    }
  }
  b.quad(cap[0], cap[1], cap[2], cap[3]);
  b.color(0xf7f8ed);
  const x = halfDepth + 0.001;
  b.quad([-x, 0.67, -0.022], [-x, 0.67, 0.022], [-x, 0.81, 0.022], [-x, 0.81, -0.022]);
  for (const y of [0.69, 0.79]) {
    const rim = (i) => [x, y + 0.026 * Math.sin((i * TAU) / 12), 0.026 * Math.cos((i * TAU) / 12)];
    for (let i = 0; i < 12; i++) b.tri([x, y, 0], rim(i + 1), rim(i));
  }
  const post = b.mesh(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const markers = new THREE.InstancedMesh(post.geometry, post.material, count);
  markers.name = 'road_delineators';
  markers.receiveShadow = true;
  return markers;
}

function realSite() {
  const t = realTown();
  return t && t.site ? t.site : null;
}
function onCarriageway(x, z) {
  if (!CW.on || !CW.straight) return false;
  const d = CW.local(x, z).d;
  return d < CW.dOuterE + 3 && d > 2 * CW.dMed - CW.dOuterE - 3;
}
function sceneryBlockKey({ x, z }) {
  return Math.floor(x / 192) + ',' + Math.floor(z / 192);
}

function propBlocks(placements, triangles) {
  if (placements.length * triangles < 12000 || placements.length < 12) return [placements];
  const blocks = new Map();
  for (const prop of placements) {
    const key = sceneryBlockKey(prop);
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(prop);
  }
  return blocks.values();
}

function windowTile(style) {
  const t = tileTexture((g) => {
    const r = mulberry32(style === 'shutter' ? 3 : style === 'brick' ? 8 : 4);
    if (style === 'brick') {
      g.fillStyle = '#b8b0a6';
      g.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 9)
        for (let x = -((y / 9) % 2) * 11; x < 512; x += 22) {
          const v = 0.75 + r() * 0.3;
          const h = r() < 0.08 ? 0.75 : 1;
          g.fillStyle = 'rgb(' + Math.round(168 * v * h) + ',' + Math.round(78 * v) + ',' + Math.round(58 * v) + ')';
          g.fillRect(x + 1, y + 1, 20, 7);
        }
    } else {
      g.fillStyle = '#f6f4ef';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 3600; i++) {
        g.fillStyle = 'rgba(0,0,0,' + r() * 0.035 + ')';
        g.fillRect(r() * 512, r() * 512, 3, 3);
      }
      for (let i = 0; i < 40; i++) {
        g.fillStyle = 'rgba(80,70,50,' + r() * 0.03 + ')';
        g.fillRect(r() * 512, r() * 512, 4 + r() * 30, 30 + r() * 120);
      }
    }
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const ox = tx * 256;
        const oy = ty * 256;
        const k = ty * 2 + tx;
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(ox, oy + 244, 256, 5);
        g.fillStyle = 'rgba(0,0,0,0.10)';
        g.fillRect(ox, oy + 249, 256, 3);
        g.fillStyle = 'rgba(0,0,0,0.05)';
        g.fillRect(ox, oy + 252, 256, 4);
        const x = ox + 78;
        const y = oy + 56;
        const w = 100;
        const h = 128;
        if (style === 'shutter') {
          g.fillStyle = '#5b7a5e';
          g.fillRect(x - 44, y - 2, 40, h + 4);
          g.fillRect(x + w + 4, y - 2, 40, h + 4);
          g.fillStyle = 'rgba(0,0,0,0.18)';
          for (let q = 0; q < 9; q++) {
            g.fillRect(x - 44, y + 8 + q * 14, 40, 2);
            g.fillRect(x + w + 4, y + 8 + q * 14, 40, 2);
          }
        }
        g.fillStyle = style === 'brick' ? '#d9d2c6' : '#e4e0d6';
        g.fillRect(x - 8, y - 8, w + 16, h + 16);
        g.fillStyle = '#fbfaf7';
        g.fillRect(x - 3, y - 3, w + 6, h + 6);
        const gr = g.createLinearGradient(x, y, x + w, y + h);
        gr.addColorStop(0, '#7d98ad');
        gr.addColorStop(0.45, '#3b5062');
        gr.addColorStop(1, '#27323d');
        g.fillStyle = gr;
        g.fillRect(x, y, w, h);
        {
          const sh = g.createLinearGradient(0, y, 0, y + 16);
          sh.addColorStop(0, 'rgba(0,0,0,0.45)');
          sh.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = sh;
          g.fillRect(x, y, w, 16);
          const sv = g.createLinearGradient(x, 0, x + 11, 0);
          sv.addColorStop(0, 'rgba(0,0,0,0.35)');
          sv.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = sv;
          g.fillRect(x, y, 11, h);
        }
        if (k === 1) {
          g.fillStyle = 'rgba(240,236,226,0.55)';
          g.fillRect(x, y, 22, h);
          g.fillRect(x + w - 22, y, 22, h);
        }
        if (k === 2) {
          g.fillStyle = 'rgba(60,90,50,0.8)';
          g.beginPath();
          g.arc(x + 22, y + h - 14, 14, 0, TAU);
          g.fill();
        }
        g.save();
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();
        const sill = y + h * (0.75 - k * 0.05);
        g.fillStyle = 'rgba(34,49,55,0.38)';
        g.beginPath();
        g.moveTo(x - 2, sill + h);
        g.lineTo(x - 2, sill - 9);
        g.lineTo(x + 23, sill - 23);
        g.lineTo(x + 49, sill - 11);
        g.lineTo(x + 49, sill - 4);
        g.lineTo(x + 71, sill - 4);
        g.lineTo(x + 88, sill - 16);
        g.lineTo(x + w + 2, sill - 10);
        g.lineTo(x + w + 2, sill + h);
        g.fill();
        for (let floor = 0; floor < 2; floor++) {
          for (let bay = 0; bay < 6; bay++) {
            g.fillStyle = 'rgba(135,151,155,0.24)';
            g.fillRect(x + 4 + bay * 17, sill + 4 + floor * 15, 6, 8);
          }
        }
        if (k === 1) {
          for (const side of [x + 2, x + w - 20]) {
            for (let fold = 0; fold < 4; fold++) {
              g.fillStyle = fold % 2 ? 'rgba(107,100,94,0.22)' : 'rgba(254,249,229,0.25)';
              g.fillRect(side + fold * 5, y, 3, h);
            }
          }
        }
        g.restore();
        const down = [0.1, 0.45, 0, 0.8][k] * (style === 'shutter' ? 0 : 1);
        if (down > 0) {
          g.fillStyle = '#d8d4cc';
          g.fillRect(x, y, w, h * down);
          g.fillStyle = 'rgba(0,0,0,0.12)';
          for (let q = 4; q < h * down; q += 5) g.fillRect(x, y + q, w, 1);
        }
        g.fillStyle = 'rgba(235,228,210,0.5)';
        g.fillRect(x, y, w, 6);
        g.fillStyle = '#fbfaf7';
        g.fillRect(x + w / 2 - 3, y, 6, h);
        if (k !== 3) g.fillRect(x, y + 40, w, 5);
        g.fillStyle = '#cfcabf';
        g.fillRect(x - 12, y + h + 6, w + 24, 9);
        g.fillStyle = 'rgba(0,0,0,0.16)';
        g.fillRect(x - 10, y + h + 15, w + 20, 5);
        if (k === 0 && style !== 'brick') {
          g.fillStyle = '#b9483a';
          for (let q = 0; q < 7; q++) {
            g.beginPath();
            g.arc(x + 8 + q * 14, y + h + 4, 5, 0, TAU);
            g.fill();
          }
          g.fillStyle = '#6f5440';
          g.fillRect(x - 4, y + h + 4, w + 8, 8);
        }
      }
  }, 512);
  t.fx = style;
  return t;
}
function shopTile() {
  return tileTexture((g) => {
    g.fillStyle = '#efece5';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 52);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, 50, 256, 5);
    g.fillStyle = '#2c3136';
    g.fillRect(10, 62, 236, 170);
    const gr = g.createLinearGradient(0, 62, 256, 232);
    gr.addColorStop(0, '#7f9cb0');
    gr.addColorStop(0.5, '#3f5466');
    gr.addColorStop(1, '#232c34');
    g.fillStyle = gr;
    g.fillRect(16, 68, 224, 158);
    g.fillStyle = '#454341';
    g.fillRect(39, 86, 177, 111);
    g.fillStyle = '#67615b';
    g.beginPath();
    g.moveTo(16, 68);
    g.lineTo(240, 68);
    g.lineTo(216, 86);
    g.lineTo(39, 86);
    g.fill();
    g.fillStyle = '#c5bba7';
    g.fillRect(50, 80, 44, 2);
    g.fillRect(153, 80, 42, 2);
    const r = mulberry32(17);
    const packaging = ['#b29e83', '#756855', '#979083', '#6c766c', '#996d59'];
    for (const shelf of [132, 166]) {
      for (let x = 44; x < 204;) {
        const width = 4 + Math.floor(r() * 8);
        const height = 8 + Math.floor(r() * 11);
        g.fillStyle = packaging[Math.floor(r() * packaging.length)];
        g.fillRect(x, shelf - height, width, height);
        g.fillStyle = 'rgba(246,236,212,.38)';
        g.fillRect(x + 1, shelf - height * 0.6, width - 2, 3);
        x += width + 1 + Math.floor(r() * 4);
      }
      g.fillStyle = '#302f2b';
      g.fillRect(40, shelf, 174, 4);
    }
    const reflection = g.createLinearGradient(0, 68, 0, 205);
    reflection.addColorStop(0, 'rgba(163,184,197,.47)');
    reflection.addColorStop(0.55, 'rgba(97,120,130,.24)');
    reflection.addColorStop(1, 'rgba(60,71,73,.12)');
    g.fillStyle = reflection;
    g.fillRect(16, 68, 224, 158);
    g.fillStyle = 'rgba(255,255,255,0.045)';
    g.beginPath();
    g.moveTo(16, 190);
    g.lineTo(150, 68);
    g.lineTo(200, 68);
    g.lineTo(16, 226);
    g.fill();
    g.fillStyle = 'rgba(250,240,210,0.18)';
    g.fillRect(16, 150, 224, 76);
    g.fillStyle = '#383f42';
    g.fillRect(16, 97, 224, 4);
    g.fillRect(125, 68, 5, 158);
    g.fillStyle = '#818788';
    g.fillRect(126, 68, 1, 158);
    {
      const sh = g.createLinearGradient(0, 68, 0, 104);
      sh.addColorStop(0, 'rgba(0,0,0,0.5)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(16, 68, 224, 36);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(16, 68, 5, 158);
    }
    g.fillStyle = '#8f8a80';
    g.fillRect(0, 234, 256, 22);
  });
}
function roofTile() {
  const t = tileTexture((g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    const r = mulberry32(31);
    for (let y = 0; y < 8; y++) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(0, y * 32 + 27, 256, 5);
      for (let x = 0; x < 8; x++) {
        g.fillStyle = 'rgba(0,0,0,' + (0.04 + ((x * 7 + y * 3) % 5) * 0.025 + r() * 0.03) + ')';
        g.fillRect(x * 32 + (y % 2) * 16, y * 32, 30, 27);
      }
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = 'rgba(70,80,40,' + r() * 0.08 + ')';
      g.fillRect(r() * 256, r() * 256, 10 + r() * 30, 6 + r() * 10);
    }
  });
  t.fx = 'roof';
  return t;
}
function corners(a) {
  const out = [];
  for (let i = 0; i + 2 < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]]);
  return out;
}
function facing(p) {
  const n = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    n.x += (a[1] - b[1]) * (a[2] + b[2]);
    n.y += (a[2] - b[2]) * (a[0] + b[0]);
    n.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const L = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / L, y: Math.abs(n.y / L), z: n.z / L };
}
function fill(g, p, flat, uv) {
  const faces = THREE.ShapeUtils.triangulateShape(
    flat.map(([a, b]) => new THREE.Vector2(a, b)),
    [],
  );
  const base = g.n;
  p.forEach((q, i) => g.v(q, uv[i][0], uv[i][1]));
  for (const f of faces) g.idx.push(base + f[0], base + f[1], base + f[2]);
}
function claddingTile() {
  const t = tileTexture((g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 64) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(x, 0, 10, 256);
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(x + 10, 0, 4, 256);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(x + 34, 0, 18, 256);
    }
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function signTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#2f6f78';
  g.fillRect(0, 0, 1024, 96);
  g.fillStyle = '#ffffff';
  g.font = 'bold 60px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function wallSeed(b, a, f) {
  const s = Math.sin(b.x * 12.9898 + b.z * 78.233 + a * 3.17 + f * 7.71) * 43758.5453;
  return s - Math.floor(s);
}
function windowGlowTile(style) {
  return tileTexture((g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const ox = tx * 256;
        const oy = ty * 256;
        const k = ty * 2 + tx;
        const x = ox + 78;
        const y = oy + 56;
        const w = 100;
        const h = 128;
        const gr = g.createLinearGradient(x, y, x, y + h);
        gr.addColorStop(0, '#fff3d2');
        gr.addColorStop(0.5, '#f1d9a6');
        gr.addColorStop(1, '#b89868');
        g.fillStyle = gr;
        g.fillRect(x, y, w, h);
        const rg = g.createRadialGradient(x + w * (k % 2 ? 0.3 : 0.65), y + 26, 2, x + w / 2, y + 30, 60);
        rg.addColorStop(0, 'rgba(255,255,240,0.9)');
        rg.addColorStop(1, 'rgba(255,255,240,0)');
        g.fillStyle = rg;
        g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(40,28,18,0.55)';
        g.fillRect(x + (k === 3 ? 10 : 56), y + h - 40, 34, 40);
        if (k === 0) g.fillRect(x + 8, y + h - 62, 20, 62);
        if (k === 1) {
          g.fillStyle = 'rgba(255,236,200,0.75)';
          g.fillRect(x, y, 22, h);
          g.fillRect(x + w - 22, y, 22, h);
        }
        if (k === 2) {
          g.fillStyle = 'rgba(10,25,8,0.85)';
          g.beginPath();
          g.arc(x + 22, y + h - 14, 14, 0, TAU);
          g.fill();
        }
        const down = [0.1, 0.45, 0, 0.8][k] * (style === 'shutter' ? 0 : 1);
        g.fillStyle = '#000';
        if (down > 0) g.fillRect(x, y, w, h * down);
        g.fillRect(x + w / 2 - 3, y, 6, h);
        if (k !== 3) g.fillRect(x, y + 40, w, 5);
      }
  }, 512);
}
function shopGlowTile() {
  return tileTexture((g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 256, 256);
    const gr = g.createLinearGradient(0, 68, 0, 226);
    gr.addColorStop(0, '#fff6dc');
    gr.addColorStop(1, '#d9c7a0');
    g.fillStyle = gr;
    g.fillRect(16, 68, 224, 158);
    const r = mulberry32(17);
    for (let s = 0; s < 3; s++) {
      g.fillStyle = 'rgba(60,45,30,0.5)';
      g.fillRect(16, 130 + s * 30, 224, 3);
      for (let i = 0; i < 12; i++) {
        g.fillStyle = 'hsla(' + Math.floor(r() * 360) + ',55%,45%,0.7)';
        g.fillRect(20 + r() * 210, 108 + s * 30, 8 + r() * 10, 20);
      }
    }
    g.fillStyle = '#000';
    g.fillRect(126, 68, 4, 158);
  });
}
const SHOPS = [
  ['Bäckerei', '#f3e3b0', '#5a3315'],
  ['Friseur', '#1f2a36', '#f2f2f2'],
  ['Blumen', '#2f6b46', '#ffffff'],
  ['Döner', '#c0392b', '#fff4d6'],
  ['Optik', '#ffffff', '#20456e'],
  ['Café', '#3b2a22', '#f0d9b5'],
  ['Kiosk', '#f2c200', '#1a1a1a'],
  ['Metzgerei', '#8e1f1f', '#ffffff'],
  ['Eiscafé', '#e9f4f7', '#d05a8a'],
  ['Bücher', '#20304a', '#f0e6c8'],
  ['Reisebüro', '#0b6aa8', '#ffffff'],
  ['Apotheke', '#ffffff', '#c41e2a'],
  ['Handy-Shop', '#111111', '#4fd1ff'],
  ['Getränke', '#2d5c88', '#ffffff'],
  ['Schuhe', '#efe7da', '#333333'],
  ['Pizzeria', '#2f7a3d', '#ffffff'],
];
function shopSigns() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d');
  SHOPS.forEach((s, i) => {
    const y = i * 64;
    g.fillStyle = s[1];
    g.fillRect(0, y, 512, 64);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, y + 60, 512, 4);
    g.fillStyle = s[2];
    g.font = (i % 3 === 0 ? 'italic ' : '') + 'bold 44px ' + (i % 2 ? 'Arial' : 'Georgia');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s[0], 256, y + 33);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

const PROPS = { geo: {}, ready: false };
function propsLoad() {
  if (PROPS.ready) return PROPS.geo;
  PROPS.ready = true;

  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const LUT = new Float32Array(256);
  for (let i = 0; i < 256; i++) LUT[i] = lin(i / 255);
  for (const key in MODELS_PROPS) {
    try {
      const s = atob(MODELS_PROPS[key]);
      const u = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      const dv = new DataView(u.buffer);
      const jl = dv.getUint32(12, true);
      const J = JSON.parse(new TextDecoder().decode(u.subarray(20, 20 + jl)));
      const bo = 20 + jl + 8;
      const read = (ai) => {
        const a = J.accessors[ai];
        const v = J.bufferViews[a.bufferView];
        const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
        const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5122: Int16Array, 5121: Uint8Array }[
          a.componentType
        ];
        const es = T.BYTES_PER_ELEMENT;
        const st = (v.byteStride || es * n) / es;
        const src = new T(u.buffer, bo + (v.byteOffset || 0) + (a.byteOffset || 0), (a.count - 1) * st + n);
        return { src, st, n, count: a.count, norm: !!a.normalized, ct: a.componentType };
      };
      for (const nd of J.nodes) {
        if (nd.mesh == null) continue;
        const me = J.meshes[nd.mesh];
        const pr = me.primitives[0];
        const at = pr.attributes;
        const sc = nd.scale ? nd.scale[0] : 1;
        const g = new THREE.BufferGeometry();
        const P = read(at.POSITION);
        const pos = new Float32Array(P.count * 3);
        for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = P.src[i * P.st + k] * sc;
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (at.COLOR_0 != null) {
          const C = read(at.COLOR_0);
          const col = new Float32Array(C.count * 3);
          for (let i = 0; i < C.count; i++)
            for (let k = 0; k < 3; k++)
              col[i * 3 + k] =
                C.ct === 5121 ? LUT[C.src[i * C.st + k]] : C.src[i * C.st + k] / (C.ct === 5123 ? 65535 : 1);
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        if (at.TEXCOORD_0 != null) {
          const U = read(at.TEXCOORD_0);
          const uv = new Float32Array(U.count * 2);
          const d = U.norm ? 65535 : 1;
          for (let i = 0; i < U.count; i++) {
            uv[i * 2] = U.src[i * U.st] / d;
            uv[i * 2 + 1] = 1 - U.src[i * U.st + 1] / d;
          }
          g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        }
        const I = read(pr.indices);
        g.setIndex(new THREE.BufferAttribute(I.ct === 5125 ? new Uint32Array(I.src) : new Uint16Array(I.src), 1));
        if (/_leaf$/.test(me.name)) {
          g.computeBoundingBox();
          const bb = g.boundingBox;
          const c = new THREE.Vector3();
          const q = new THREE.Vector3();
          const nn = new Float32Array(P.count * 3);
          bb.getCenter(c);
          c.y = bb.min.y + (bb.max.y - bb.min.y) * 0.45;
          for (let i = 0; i < P.count; i++) {
            q.set(pos[i * 3] - c.x, (pos[i * 3 + 1] - c.y) * 0.8, pos[i * 3 + 2] - c.z).normalize();
            q.y += 0.35;
            q.normalize();
            nn[i * 3] = q.x;
            nn[i * 3 + 1] = q.y;
            nn[i * 3 + 2] = q.z;
          }
          g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
        } else g.computeVertexNormals();
        g.computeBoundingBox();
        g.computeBoundingSphere();
        PROPS.geo[me.name] = g;
      }
    } catch (e) {
      console.warn('props: could not read ' + key, e);
    }
  }
  return PROPS.geo;
}

function leafAtlas() {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const r = mulberry32(99);
  const cells = [
    {
      k: 'heart',
      col: [
        [92, 42, 30],
        [98, 48, 36],
        [84, 40, 25],
        [104, 38, 42],
      ],
      sz: 13,
      n: 400,
    },
    {
      k: 'birch',
      col: [
        [82, 50, 40],
        [76, 52, 46],
        [88, 45, 34],
        [70, 55, 52],
      ],
      sz: 8,
      n: 420,
    },
    {
      k: 'palm',
      col: [
        [100, 40, 24],
        [106, 42, 29],
        [94, 38, 20],
        [110, 36, 34],
      ],
      sz: 21,
      n: 75,
    },
    {
      k: 'fir',
      col: [
        [120, 28, 20],
        [128, 30, 25],
        [112, 26, 17],
      ],
      sz: 0,
      n: 0,
    },
    null,
    null,
    null,
    {
      k: 'fir',
      col: [
        [132, 24, 23],
        [118, 28, 19],
        [126, 22, 27],
      ],
      sz: 0,
      n: 0,
    },
  ];
  const hsl = (a, dl) => 'hsl(' + a[0] + ',' + a[1] + '%,' + Math.max(5, a[2] + (dl || 0)) + '%)';
  cells.forEach((cl, i) => {
    if (!cl) return;
    const ox = (i % 4) * 256;
    const oy = Math.floor(i / 4) * 256;
    g.save();
    g.beginPath();
    g.rect(ox + 2, oy + 2, 252, 252);
    g.clip();
    if (cl.k === 'fir') {
      g.lineCap = 'round';
      const twig = (x0, y0, x1, y1, L, w) => {
        g.strokeStyle = '#4a3a2c';
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / 2.2);
        for (let k = 0; k < n; k++) {
          const t = k / n;
          const x = x0 + (x1 - x0) * t;
          const y = y0 + (y1 - y0) * t;
          const a = Math.atan2(y1 - y0, x1 - x0);
          for (const sd of [1, -1]) {
            const aa = a + sd * (0.9 + r() * 0.4);
            const l = L * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 1.3))) * (0.7 + r() * 0.5);
            g.strokeStyle = hsl(cl.col[Math.floor(r() * cl.col.length)], (r() - 0.5) * 12 + (sd > 0 ? 4 : -3));
            g.lineWidth = 1.6;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + Math.cos(aa) * l, y + Math.sin(aa) * l);
            g.stroke();
          }
        }
      };
      const cy = oy + 128;
      for (const side of [-1, 1]) {
        for (let b = 0; b < 22; b++) {
          const t = b / 22;
          const x = ox + 3 + t * 210;
          const reach = (1 - t * 0.72) * (91 + r() * 25);
          const tx = Math.min(ox + 250, x + 28 + reach * 0.4);
          const ty = cy + side * reach;
          g.fillStyle = hsl(cl.col[b % cl.col.length], 6 + r() * 7);
          g.beginPath();
          g.moveTo(x - 13, cy + side * 3);
          g.quadraticCurveTo(x + 8, ty - side * 16, tx, ty);
          g.quadraticCurveTo(tx - 7, ty - side * 27, x + 31, cy - side * 5);
          g.fill();
          twig(x, cy, tx, ty, 14, 2);
        }
      }
      twig(ox + 6, cy, ox + 250, cy + 6, 17, 4);
    } else {
      g.strokeStyle = '#5a4a3a';
      g.lineCap = 'round';
      for (let t = 0; t < 7; t++) {
        const a = r() * TAU;
        g.lineWidth = 1.5 + r() * 2;
        g.beginPath();
        g.moveTo(ox + 128, oy + 250);
        g.quadraticCurveTo(
          ox + 128 + Math.cos(a) * 40,
          oy + 160,
          ox + 128 + Math.cos(a) * 100,
          oy + 128 + Math.sin(a) * 90,
        );
        g.stroke();
      }
      for (let k = 0; k < cl.n; k++) {
        const a = r() * TAU;
        const d = Math.sqrt(r()) * 110;
        const x = ox + 128 + Math.cos(a) * d;
        const y = oy + 124 + Math.sin(a) * d * 0.95;
        const hc = cl.col[Math.floor(r() * cl.col.length)];
        const dl = (y - oy - 128) * -0.06 + (r() - 0.5) * 10;
        const s = cl.sz * (0.75 + r() * 0.5);
        g.save();
        g.translate(x, y);
        g.rotate(r() * TAU);
        if (cl.k === 'palm') {
          for (let f = -3; f <= 3; f++) {
            g.save();
            g.rotate(f * 0.38);
            g.fillStyle = hsl(hc, dl - Math.abs(f) * 2);
            g.beginPath();
            g.ellipse(0, -s * (1 - Math.abs(f) * 0.12), s * 0.26, s * (1 - Math.abs(f) * 0.12), 0, 0, TAU);
            g.fill();
            g.strokeStyle = hsl(hc, dl + 10);
            g.lineWidth = 0.8;
            g.beginPath();
            g.moveTo(0, 0);
            g.lineTo(0, -s * 1.8);
            g.stroke();
            g.restore();
          }
        } else {
          g.fillStyle = hsl(hc, dl);
          g.beginPath();
          if (cl.k === 'heart') {
            g.moveTo(0, s * 0.9);
            g.bezierCurveTo(s * 1.1, s * 0.2, s * 0.8, -s * 0.9, 0, -s * 0.5);
            g.bezierCurveTo(-s * 0.8, -s * 0.9, -s * 1.1, s * 0.2, 0, s * 0.9);
          } else {
            g.moveTo(0, -s);
            g.lineTo(s * 0.6, s * 0.1);
            g.lineTo(0, s * 0.8);
            g.lineTo(-s * 0.6, s * 0.1);
            g.closePath();
          }
          g.fill();
          g.strokeStyle = hsl(hc, dl + 12);
          g.lineWidth = 0.9;
          g.beginPath();
          g.moveTo(0, s * 0.8);
          g.lineTo(0, -s * 0.5);
          g.stroke();
        }
        g.restore();
      }
    }
    g.restore();
  });
  const im = g.getImageData(0, 0, W, H).data;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = ((H - 1 - y) * W + x) * 4;
      const d = (y * W + x) * 4;
      const a = im[s + 3];
      if (a > 8) {
        out[d] = im[s];
        out[d + 1] = im[s + 1];
        out[d + 2] = im[s + 2];
        out[d + 3] = a;
      } else {
        out[d] = 62;
        out[d + 1] = 86;
        out[d + 2] = 40;
        out[d + 3] = 0;
      }
    }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function barkTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  const r = mulberry32(5);
  g.fillStyle = '#c8c8c8';
  g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 70; i++) {
    const x = r() * 128;
    const w = 2 + r() * 5;
    const v = Math.round(90 + r() * 70);
    g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
    let y = r() * 256;
    for (let k = 0; k < 8; k++) {
      g.fillRect(x + Math.sin(y * 0.05) * 3, y, w, 10 + r() * 20);
      y = (y + 12 + r() * 20) % 256;
    }
  }
  for (let i = 0; i < 400; i++) {
    const v = Math.round(160 + r() * 90);
    g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
    g.fillRect(r() * 128, r() * 256, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.fx = 'bark';
  return t;
}
function wireTexture() {
  const t = tileTexture((g) => {
    g.fillStyle = '#3a4239';
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 2, 64);
    for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 64, 2);
  }, 64);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function hedgeTexture() {
  return tileTexture((g) => {
    const r = mulberry32(21);
    g.fillStyle = '#233b1c';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const x = r() * 256;
      const y = r() * 256;
      const s = 3 + r() * 5;
      const l = 18 + r() * 22 + (r() < 0.1 ? 10 : 0);
      g.fillStyle = 'hsl(' + (88 + r() * 24) + ',' + (35 + r() * 20) + '%,' + l + '%)';
      for (const dx of [-256, 0, 256])
        for (const dy of [-256, 0, 256]) {
          g.save();
          g.translate(x + dx, y + dy);
          g.rotate(r() * TAU);
          g.beginPath();
          g.ellipse(0, 0, s, s * 0.55, 0, 0, TAU);
          g.fill();
          g.restore();
        }
    }
  });
}
function posterTexture(n, w, h, seed) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const r = mulberry32(seed);
  const words = [
    ['KONZERT', 'Stadthalle · Sa 20 Uhr'],
    ['FLOHMARKT', 'Sonntag am Mainufer'],
    ['ZIRKUS', 'Nur 3 Tage!'],
    ['SOMMERFEST', 'Eintritt frei'],
    ['THEATER', 'Die Räuber · Schiller'],
    ['KINO', 'Open Air im Park'],
    ['WAHL', 'Ihre Stimme zählt'],
    ['JAZZ', 'Hafen 2 · Fr 21 Uhr'],
  ];
  const pal = [
    '#d7263d',
    '#1b998b',
    '#f46036',
    '#2e294e',
    '#e2c044',
    '#3a86ff',
    '#8338ec',
    '#ff006e',
    '#06d6a0',
    '#118ab2',
  ];
  g.fillStyle = '#e8e2d4';
  g.fillRect(0, 0, w, h);
  const pw = w / n;
  for (let i = 0; i < n; i++) {
    const x = i * pw + 3;
    const b = pal[Math.floor(r() * pal.length)];
    const f = pal[Math.floor(r() * pal.length)];
    const wd = words[Math.floor(r() * words.length)];
    g.fillStyle = b;
    g.fillRect(x, 4, pw - 6, h - 8);
    g.fillStyle = f;
    if (r() < 0.6) {
      g.beginPath();
      g.arc(x + pw / 2, h * 0.42, pw * 0.3, 0, TAU);
      g.fill();
    } else g.fillRect(x + 8, h * 0.2, pw - 22, h * 0.36);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = 'bold ' + Math.round(pw * 0.17) + 'px Arial';
    g.fillText(wd[0], x + pw / 2, h * 0.74);
    g.font = Math.round(pw * 0.085) + 'px Arial';
    g.fillText(wd[1], x + pw / 2, h * 0.84);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
const FIELD_KINDS = ['wheat', 'rape', 'maize', 'meadow', 'plough', 'stubble'];
function fieldTexture(kind) {
  return tileTexture((g) => {
    const r = mulberry32(41 + FIELD_KINDS.indexOf(kind) * 7);
    const S = 512;
    const base = {
      wheat: '#b3a36a',
      rape: '#b9b257',
      maize: '#6f8848',
      meadow: '#7b9658',
      plough: '#6d5a45',
      stubble: '#a69a72',
    }[kind];
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) {
      const x = r() * S;
      const y = r() * S;
      const q = 30 + r() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, q);
      const lt = r() < 0.5;
      gr.addColorStop(0, lt ? 'rgba(255,250,220,0.10)' : 'rgba(30,25,10,0.10)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      for (const dx of [-S, 0, S])
        for (const dy of [-S, 0, S]) {
          g.save();
          g.translate(dx, dy);
          g.fillStyle = gr;
          g.fillRect(x - q, y - q, 2 * q, 2 * q);
          g.restore();
        }
    }
    const rows = { wheat: 16, rape: 21, maize: 42, meadow: 0, plough: 26, stubble: 16 }[kind];
    if (rows)
      for (let x = 0; x < S; x += rows) {
        if (kind === 'plough') {
          const gr = g.createLinearGradient(x, 0, x + rows, 0);
          gr.addColorStop(0, 'rgba(25,15,5,0.35)');
          gr.addColorStop(0.5, 'rgba(255,230,200,0.10)');
          gr.addColorStop(1, 'rgba(25,15,5,0.25)');
          g.fillStyle = gr;
          g.fillRect(x, 0, rows, S);
        } else if (kind === 'maize') {
          g.fillStyle = 'rgba(60,45,25,0.45)';
          g.fillRect(x, 0, rows * 0.35, S);
          for (let y = 0; y < S; y += 6) {
            g.fillStyle = 'rgba(' + (r() < 0.5 ? '150,180,90' : '40,70,30') + ',0.5)';
            g.fillRect(x + rows * 0.35 + r() * rows * 0.5, y, 5, 5);
          }
        } else {
          g.fillStyle = 'rgba(40,35,15,' + (0.06 + r() * 0.05) + ')';
          g.fillRect(x, 0, 3, S);
        }
      }
    const n = kind === 'meadow' ? 9000 : 6000;
    for (let i = 0; i < n; i++) {
      let c;
      if (kind === 'rape') c = r() < 0.55 ? 'rgba(220,200,70,0.35)' : 'rgba(90,110,50,0.3)';
      else if (kind === 'meadow')
        c =
          r() < 0.03
            ? r() < 0.5
              ? 'rgba(240,240,230,0.7)'
              : 'rgba(210,190,60,0.6)'
            : 'hsla(' + (75 + r() * 30) + ',35%,' + (25 + r() * 25) + '%,0.35)';
      else if (kind === 'plough') c = 'rgba(' + (r() < 0.5 ? '140,120,95' : '45,35,25') + ',0.4)';
      else c = 'rgba(' + (r() < 0.5 ? '235,220,170' : '80,70,35') + ',0.18)';
      g.fillStyle = c;
      g.fillRect(r() * S, r() * S, 2, 2 + r() * 3);
    }
  }, 512);
}

const TREES = { list: [], vars: [], imp: null, near: 55, mid: 170, lastX: 1e9, lastZ: 1e9, t: 0, mats: null };
const TREE_VARS = ['linde0', 'linde1', 'birke0', 'birke1', 'kastanie0', 'kastanie1', 'saeule0', 'fichte0', 'fichte1'];
function windMaterial(mat, amp) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = SCENERY.wind;
    sh.vertexShader =
      'uniform float uWind;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          '#ifdef USE_INSTANCING',
          'float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;',
          '#else',
          'float ph = 0.0;',
          '#endif',
          'float hw = max(0.0, position.y - 2.0) * ' + amp.toFixed(4) + ';',
          'transformed.x += sin(uWind * 1.3 + ph + position.y * 0.35) * hw + sin(uWind * 3.7 + ph * 2.0 + position.x) * hw * 0.35;',
          'transformed.z += cos(uWind * 1.1 + ph * 1.3 + position.y * 0.3) * hw * 0.7;',
        ].join('\n'),
      );
  };
  return mat;
}
export const SCENERY = { wind: { value: 0 } };

function treesBuild(scene, geo) {
  const T = TREES;
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  if (!geo.linde0_leaf) return false;
  const leafMat = windMaterial(
    new THREE.MeshLambertMaterial({ map: leafAtlas(), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true }),
    0.006,
  );
  const woodMat = new THREE.MeshLambertMaterial({ map: barkTexture(), vertexColors: true });
  leafMat.userData.rt = true;
  T.mats = { leaf: leafMat, wood: woodMat };
  const counts = TREE_VARS.map(() => 0);
  for (const t of T.list) counts[t.v]++;
  T.vars = TREE_VARS.map((n, i) => {
    const N = Math.max(1, counts[i]);
    const mk = (g, m, cast) => {
      const im = new THREE.InstancedMesh(g, m, N);
      im.frustumCulled = false;
      im.castShadow = cast;
      im.receiveShadow = true;
      im.count = 0;
      scene.add(im);
      return im;
    };
    const leaf = mk(geo[n + '_leaf'], leafMat, true);
    const wood = mk(geo[n + '_wood'], woodMat, true);
    const wood1 = mk(geo[n + '_wood1'], woodMat, true);
    leaf.count = N;
    for (let k = 0; k < N; k++) leaf.setColorAt(k, col.setRGB(1, 1, 1));
    leaf.count = 0;
    const bb = geo[n + '_leaf'].boundingBox.clone().union(geo[n + '_wood'].boundingBox);
    return { name: n, leaf, wood, wood1, bb, S: Math.max(bb.max.y, bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 1.04 };
  });
  for (const t of T.list) {
    d.position.set(t.x, 0, t.z);
    d.rotation.set(0, t.ry, 0);
    t.crownWidth = 0.76 + 0.28 * wallSeed(t, 2, 4);
    d.scale.set(t.k * t.crownWidth, t.k, t.k * t.crownWidth);
    d.updateMatrix();
    t.m = new Float32Array(16);
    d.matrix.toArray(t.m);
    col.setHSL(t.hue, t.sat, t.lum);
    t.c = new Float32Array([col.r, col.g, col.b]);
  }
  const ig = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(T.list.length * 2), 2);
  ig.setAttribute('iCell', cell);
  const im = new THREE.MeshBasicMaterial({ alphaTest: 0.45, side: THREE.DoubleSide });
  im.userData.rt = true;
  im.onBeforeCompile = (sh) => {
    sh.vertexShader =
      'attribute vec2 iCell;\n' +
      sh.vertexShader
        .replace(
          '#include <uv_vertex>',
          '#include <uv_vertex>\nvMapUv = (uv * vec2(0.98, 0.98) + vec2(0.01, 0.0) + iCell) * 0.25;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
       vec2 toEye = cameraPosition.xz - (modelMatrix * instanceMatrix[3]).xz;
       vec2 right = vec2(toEye.y, -toEye.x) * inversesqrt(max(dot(toEye, toEye), 0.001));
       transformed.xz = right * position.x;`,
        );
  };
  const imp = new THREE.InstancedMesh(ig, im, T.list.length);
  imp.frustumCulled = false;
  imp.castShadow = false;
  imp.receiveShadow = false;
  scene.add(imp);
  for (let k = 0; k < T.list.length; k++) imp.setColorAt(k, col.setRGB(1, 1, 1));
  imp.count = 0;
  T.imp = imp;
  T.cell = cell;
  return true;
}
export function sceneryBake(renderer) {
  const T = TREES;
  if (!T.imp) return;
  const geo = PROPS.geo;
  const rt = new THREE.WebGLRenderTarget(2048, 2048, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });
  rt.texture.generateMipmaps = true;
  const sc = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  sc.add(new THREE.HemisphereLight(0xdfeaff, 0x5b5f4a, illuminanceToScene(30000)));
  const sun = new THREE.DirectionalLight(0xfff0dc, illuminanceToScene(50000));
  sun.position.set(-40, 60, 50);
  sc.add(sun);
  const old = {
    tm: renderer.toneMapping,
    cc: renderer.getClearColor(new THREE.Color()),
    ca: renderer.getClearAlpha(),
    ac: renderer.autoClear,
  };
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x3e5628, 0);
  renderer.clear();
  renderer.autoClear = false;
  T.vars.forEach((v, i) => {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geo[v.name + '_wood'], T.mats.wood), new THREE.Mesh(geo[v.name + '_leaf'], T.mats.leaf));
    sc.add(grp);
    const S = v.S;
    const cx = (i % 4) * 512;
    const cy = Math.floor(i / 4) * 512;
    cam.left = -S / 2;
    cam.right = S / 2;
    cam.bottom = 0;
    cam.top = S;
    cam.position.set(0, 0, 80);
    cam.lookAt(0, 0, 0);
    cam.position.y = 0;
    cam.updateProjectionMatrix();
    rt.viewport.set(cx, cy, 512, 512);
    rt.scissor.set(cx, cy, 512, 512);
    rt.scissorTest = true;
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
    sc.remove(grp);
  });
  rt.scissorTest = false;
  renderer.setRenderTarget(null);
  renderer.toneMapping = old.tm;
  renderer.setClearColor(old.cc, old.ca);
  renderer.autoClear = old.ac;
  T.imp.material.map = rt.texture;
  T.imp.material.needsUpdate = true;
  T.imp.material.userData.rt = true;
  T.rt = rt;
  sceneryUpdate(P.x, P.z, true);
}
const TREE_IMP = { list: null, vars: null, n: -1, m: null, c: null, cell: null, near: [] };
function treeImpostors(T) {
  const I = TREE_IMP;
  if (I.list === T.list && I.vars === T.vars && I.n === T.list.length) return I;
  const n = T.list.length;
  I.list = T.list;
  I.vars = T.vars;
  I.n = n;
  I.m = new Float32Array(n * 16);
  I.c = new Float32Array(n * 3);
  I.cell = new Float32Array(n * 2);
  T.list.forEach((t, k) => {
    const s = T.vars[t.v].S * t.k;
    const o = k * 16;
    I.m[o] = s * t.crownWidth;
    I.m[o + 5] = s;
    I.m[o + 10] = s * t.crownWidth;
    I.m[o + 12] = t.m[12];
    I.m[o + 14] = t.m[14];
    I.m[o + 15] = 1;
    I.c.set(t.c, k * 3);
    I.cell[k * 2] = t.v % 4;
    I.cell[k * 2 + 1] = Math.floor(t.v / 4);
  });
  return I;
}
export function sceneryUpdate(px, pz, force) {
  const T = TREES;
  SCENERY.wind.value = performance.now() / 1000;
  blobUpdate(px, pz);
  if (!T.imp || !T.vars.length) return;
  if (!force && hyp(px - T.lastX, pz - T.lastZ) < 8) return;
  T.lastX = px;
  T.lastZ = pz;
  const n2 = T.near * T.near;
  const m2 = T.mid * T.mid;
  const cnt = T.vars.map(() => [0, 0, 0]);
  const IA = T.imp.instanceMatrix.array;
  const IC = T.imp.instanceColor.array;
  const cell = T.cell.array;
  const ready = !!T.imp.material.map;
  let ni = 0;
  const meshTree = (t) => {
    const v = T.vars[t.v];
    const c = cnt[t.v];
    const dx = t.x - px;
    const dz = t.z - pz;
    const k = c[0]++;
    v.leaf.instanceMatrix.array.set(t.m, k * 16);
    v.leaf.instanceColor.array.set(t.c, k * 3);
    if (dx * dx + dz * dz < n2) v.wood.instanceMatrix.array.set(t.m, c[1]++ * 16);
    else v.wood1.instanceMatrix.array.set(t.m, c[2]++ * 16);
  };
  if (!ready) for (const t of T.list) meshTree(t);
  else {
    const I = treeImpostors(T);
    let prev = 0;
    const flush = (end) => {
      if (end <= prev) return;
      IA.set(I.m.subarray(prev * 16, end * 16), ni * 16);
      IC.set(I.c.subarray(prev * 3, end * 3), ni * 3);
      cell.set(I.cell.subarray(prev * 2, end * 2), ni * 2);
      ni += end - prev;
    };
    for (const k of listNear(listGrid(T.list, 64), px, pz, T.mid, I.near)) {
      const t = T.list[k];
      const dx = t.x - px;
      const dz = t.z - pz;
      if (dx * dx + dz * dz >= m2) continue;
      flush(k);
      prev = k + 1;
      meshTree(t);
    }
    flush(T.list.length);
  }
  T.vars.forEach((v, i) => {
    const c = cnt[i];
    v.leaf.count = c[0];
    v.wood.count = c[1];
    v.wood1.count = c[2];
    for (const m of [v.leaf, v.wood, v.wood1]) {
      m.instanceMatrix.needsUpdate = true;
      m.visible = m.count > 0;
    }
    v.leaf.instanceColor.needsUpdate = true;
  });
  T.imp.count = ni;
  T.imp.instanceMatrix.needsUpdate = true;
  T.imp.instanceColor.needsUpdate = true;
  T.cell.needsUpdate = true;
  T.imp.visible = ni > 0;
}

const LOOKS = {
  klein: {
    floors: 0,
    width: 1,
    gap: 1,
    front: 1,
    shops: 0.7,
    timber: 0,
    flat: 0,
    roofK: 1,
    trees: 1,
    walls: null,
    roofs: null,
  },
  alt: {
    floors: 1,
    width: 0.72,
    gap: 0.12,
    front: 0.15,
    shops: 0.85,
    midShops: 0.35,
    timber: 0.55,
    flat: 0,
    roofK: 1.45,
    trees: 0.35,
    walls: [0xf3e7cf, 0xead2a8, 0xe6c49a, 0xf4eee2, 0xd9b39c, 0xe9c4a4, 0xf0dc9c, 0xcfa98a, 0xe8d8bc],
    roofs: [0x9a4636, 0x84392c, 0xa4533a, 0x8c3f30, 0x7a3a2c],
  },
  dorf: {
    floors: -1,
    width: 1.12,
    gap: 2.4,
    front: 1.9,
    shops: 0.2,
    timber: 0.22,
    flat: 0,
    roofK: 1.25,
    trees: 2.2,
    walls: [0xf6f2e9, 0xf3ecdc, 0xe6e1d6, 0xd8c8b0, 0xead9b6],
    roofs: [0x84392c, 0x55555c, 0x3f4247, 0x7a4c3c],
    brick: 0.45,
  },
  gewerbe: {
    floors: -1,
    maxFloors: 2,
    width: 2.1,
    gap: 1.3,
    front: 1.7,
    shops: 0,
    timber: 0,
    flat: 1,
    roofK: 1,
    trees: 0.3,
    walls: [0xc9ced3, 0xb7c0c8, 0xd8dcdf, 0x9fb0bd, 0xe1e3e4, 0xa9b4bb],
    roofs: [0x55555c],
  },
  vorstadt: {
    floors: 0,
    maxFloors: 2,
    width: 1.05,
    gap: 1.7,
    front: 1.45,
    shops: 0.35,
    timber: 0,
    flat: 0.65,
    roofK: 0.8,
    trees: 1.3,
    walls: [0xf7f7f4, 0xeceeee, 0xe1e4e6, 0xd6d9d6, 0xf2efe8, 0xc9ccc8],
    roofs: [0x3f4247, 0x55555c, 0x2e3134],
  },
};
export function buildScenery(scene) {
  const look = LOOKS[MAP.style] || LOOKS.klein;
  const M = MAP;
  const blds = discGrid();
  const footprints = [];
  const footprint = (x, z, ax, az, w, dp) => ({ x, z, ax, az, hw: w / 2, hd: dp / 2 });
  const reach = (f, lx, lz) => f.hw * Math.abs(f.ax * lx + f.az * lz) + f.hd * Math.abs(-f.az * lx + f.ax * lz);
  const apart = (a, b) =>
    [
      [a.ax, a.az],
      [-a.az, a.ax],
      [b.ax, b.az],
      [-b.az, b.ax],
    ].some(([lx, lz]) => Math.abs((b.x - a.x) * lx + (b.z - a.z) * lz) > reach(a, lx, lz) + reach(b, lx, lz) + 0.25);
  const footprintFree = (f) => footprints.every((o) => apart(o, f));
  const clearOfOwnRoad = (f, e) => {
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const x = f.x + f.ax * f.hw * i - f.az * f.hd * j;
        const z = f.z + f.az * f.hw * i + f.ax * f.hd * j;
        if (e.poly.project(x, z).dist < e.hw + (e.sw || 0)) return false;
      }
    return true;
  };
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  const R2 = mulberry32(4242);
  const rr = (a, b) => a + (b - a) * R2();
  const pick = (arr) => arr[Math.floor(R2() * arr.length)];
  const L = (o) =>
    new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true, side: THREE.DoubleSide }, o || {}));
  const shared = {
    win: new GeoB(),
    winS: new GeoB(),
    brick: new GeoB(),
    shop: new GeoB(),
    roof: new GeoB(),
    plain: new GeoB(),
    field: new GeoB(),
    sign: new GeoB(),
    trim: new GeoB(),
    clad: new GeoB(),
  };
  const detailBlocks = new Map();
  const houseGeometry = (b) => {
    const key = sceneryBlockKey(b);
    if (!detailBlocks.has(key)) detailBlocks.set(key, { ...shared, plain: new GeoB(), trim: new GeoB() });
    return detailBlocks.get(key);
  };
  const geo = propsLoad();
  const PL = {};
  SCENERY.PL = PL;
  const put = (name, x, z, ry, o) => {
    const q = Object.assign({ x, z, ry: ry || 0, y: 0 }, o || {});
    if (onDrive(name, q)) return;
    (PL[name] || (PL[name] = [])).push(q);
  };
  const propFoot = (name, q) => {
    const g = geo[name];
    if (!g) return null;
    d.position.set(q.x, q.y || 0, q.z);
    d.rotation.set(0, q.ry || 0, 0);
    if (Array.isArray(q.s)) d.scale.set(q.s[0], q.s[1], q.s[2]);
    else d.scale.setScalar(q.s || 1);
    d.updateMatrix();
    const b = occLowBox(g);
    if (!(b.x1 > b.x0)) return null;
    return [
      [b.x0, b.z0],
      [b.x1, b.z0],
      [b.x1, b.z1],
      [b.x0, b.z1],
    ].map(([px, pz]) => {
      const w = new THREE.Vector3(px, b.y0, pz).applyMatrix4(d.matrix);
      return [w.x, w.z];
    });
  };
  const isDrive = (o) => o.kind === 'drive';
  const onDrive = (name, q) => {
    if (!SCENERY.drives.length || name === 'garage' || q.drive || q.y > OVERHEAD) return false;
    const F = propFoot(name, q);
    return !!(F && occFind(F, 0.05, isDrive));
  };
  const nearRoad = (x, z, r, skip) => {
    for (const e of M.edgeList) {
      if (e === skip) continue;
      const b = e.bb;
      if (x < b[0] - r || x > b[1] + r || z < b[2] - r || z > b[3] + r) continue;
      if (e.poly.project(x, z).dist < e.hw + (e.sw || 0) + r) return true;
    }
    return false;
  };
  const wallC = look.walls || [
    0xf3ecdc, 0xead9b6, 0xe2c79a, 0xf6f2e9, 0xd8dfe2, 0xe9c4a4, 0xd9b39c, 0xf0dc9c, 0xcdd6c4, 0xe6e1d6, 0xc9b8a4,
  ];
  const roofC = look.roofs || [0x9a4636, 0x84392c, 0x55555c, 0x7a4c3c, 0xa4533a, 0x3f4247];
  const doorC = [0x5a3d2b, 0x2f4a3a, 0x7a2a22, 0x2d3b55, 0xe9e6df];
  const binC = [0x3a3d40, 0x3a3d40, 0x2c5fa8, 0x6b4a2e, 0xe8c516];
  const balC = [0xe9e5dc, 0xc9d6dc, 0xd7c3a0, 0xb8c7b0, 0xf0f0ec, 0xc96f4a, 0x8aa1b5];
  const rows = [];
  const gardenTrees = [];
  const streetTrees = [];
  const parkTrees = [];
  const lod2 = W3.lod2;
  SCENERY.parks = parkLots(M, lod2);
  const inPark = (x, z, r) =>
    SCENERY.parks.some(
      (k) =>
        Math.abs((x - k.x) * k.ax + (z - k.z) * k.az) < k.hl + r &&
        Math.abs((x - k.x) * k.fx + (z - k.z) * k.fz) < k.hd + r,
    );

  const centreLot = M.edgeList.find((e) => e.centre && e.bay);
  if (centreLot && !realSite()) {
    const side = centreLot.bay.side;
    const p = centreLot.poly.at((centreLot.bay.s0 + centreLot.bay.s1) / 2);
    const set = centreLot.hw + centreLot.sw + 2.5 + 11 + 15 / 2;
    footprints.push(footprint(p.x - p.dz * side * set, p.z + p.dx * side * set, p.dx, p.dz, 34, 15));
  }
  const lod2Chunks = new Map();
  const realBoxes = partBoxes(lod2 ? lod2.parts : []);
  const realParts = [];
  const lod2Near = (x, z, r) =>
    !!lod2 &&
    (lod2.box
      ? x > lod2.box[0] - r && x < lod2.box[2] + r && z > lod2.box[1] - r && z < lod2.box[3] + r
      : hyp(x - lod2.centre[0], z - lod2.centre[1]) < lod2.radius + r);
  if (lod2) realBuildings(lod2);
  for (const e of M.edgeList)
    if (e.town && !e.lot) {
      const lk = e.centre ? LOOKS.gewerbe : look;
      const urban = e.kind === 'main';
      const mid = e.kind === 'town';
      for (const side of [1, -1]) {
        let s = e.trimA + 6 + wr(0, 4);
        const row = { e, side, list: [] };
        rows.push(row);
        while (s < e.len - e.trimB - 8) {
          if (e.centre && side === e.bay.side && s + 12 > e.bay.s0 - 24 && s < e.bay.s1 + 24) {
            s += 6;
            continue;
          }
          const base = urban ? (W3.wrng() < 0.45 ? 4 : 3) : mid ? (W3.wrng() < 0.5 ? 3 : 2) : W3.wrng() < 0.25 ? 1 : 2;
          const w = (urban ? wr(9, 15) : wr(8.5, 12.5)) * lk.width;
          const dp = wr(8.5, 11);
          const floors = Math.max(1, Math.min(urban ? 5 : lk.maxFloors || 5, base + lk.floors));
          const bay =
            (e.bay && e.bay.side === side && s + w + 3 > e.bay.s0 - 8 && s < e.bay.s1 + 8) ||
            (e.bus && e.bus.side === side && s + w + 3 > e.bus.s - 26 && s < e.bus.s + 26);
          const close = lk.front < 0.5;
          const p = e.poly.at(s + w / 2);
          const front = e.hw + e.sw + (urban || close ? wr(0.4, 1.2) : wr(3, 6) * lk.front) + (bay ? 3.4 : 0);
          const set = front + dp / 2;
          const x = p.x - p.dz * side * set;
          const z = p.z + p.dx * side * set;
          const r = Math.max(w, dp) / 2 + 0.4;
          if (
            !nearRoad(x, z, r - (urban || close ? 1 : 0), e) &&
            !inPark(x, z, r + 1.6) &&
            !lod2Near(x, z, r) &&
            !blds.some(x, z, r, (o) => hyp(o.x - x, o.z - z) < o.r + r - (urban || close ? 2.2 : 0)) &&
            footprintFree(footprint(x, z, p.dx, p.dz, w, dp)) &&
            clearOfOwnRoad(footprint(x, z, p.dx, p.dz, w, dp), e)
          ) {
            blds.push({ x, z, r });
            footprints.push(footprint(x, z, p.dx, p.dz, w, dp));
            OBST.push({ x, z, hl: w / 2, hw: dp / 2, c: p.dx, s: p.dz });
            const b = {
              x,
              z,
              ax: p.dx,
              az: p.dz,
              fx: p.dz * side,
              fz: -p.dx * side,
              w,
              dp,
              floors,
              urban,
              mid,
              zone: !!e.zone,
              front,
              sd: e.hw + e.sw,
              hedge: e.zone && !bay && !close,
              s0: s,
              s1: s + w,
              bay,
              close,
              lk,
            };
            house(b);
            row.list.push(b);
          }
          s += w + (urban ? wr(0.3, 1.6) : (mid ? wr(1.5, 4) : wr(3.5, 7.5)) * lk.gap);
        }
      }
    }
  const centreEdge = M.edgeList.find((e) => e.centre && e.bay);
  const site = realSite();
  if (site) siteModel(site, centreEdge);
  else if (centreEdge) testCentre(centreEdge);
  if (lod2) realFronts(lod2);
  function testCentre(e) {
    const side = e.bay.side;
    const sm = (e.bay.s0 + e.bay.s1) / 2;
    const p = e.poly.at(sm);
    const width = 34;
    const depth = 15;
    const forecourt = 11;
    const kerb = e.hw + e.sw + 2.5;
    const set = kerb + forecourt + depth / 2;
    const x = p.x - p.dz * side * set;
    const z = p.z + p.dx * side * set;
    const b = {
      x,
      z,
      ax: p.dx,
      az: p.dz,
      fx: p.dz * side,
      fz: -p.dx * side,
      w: width,
      dp: depth,
      floors: 2,
      urban: false,
      mid: true,
      zone: false,
      front: kerb + forecourt,
      sd: e.hw + e.sw,
      hedge: false,
      s0: sm - width / 2,
      s1: sm + width / 2,
      bay: true,
      close: false,
      lk: Object.assign({}, LOOKS.gewerbe, { walls: [0xeef0f1], flat: 1 }),
    };
    blds.push({ x, z, r: width / 2 + 1 });
    OBST.push({ x, z, hl: width / 2, hw: depth / 2, c: p.dx, s: p.dz });
    house(b);
    const P = (a, f, y) => [x + b.ax * a + b.fx * f, y, z + b.az * a + b.fz * f];
    const hd = depth / 2;
    shared.plain.color(0x5a5f64);
    shared.plain.quad(
      P(-width / 2 - 4, hd, 0.04),
      P(width / 2 + 4, hd, 0.04),
      P(width / 2 + 4, hd + forecourt, 0.04),
      P(-width / 2 - 4, hd + forecourt, 0.04),
    );
    shared.plain.color(0xf2f2ee);
    for (let a = -width / 2; a <= width / 2; a += 2.6)
      shared.plain.box(P, a - 0.06, a + 0.06, hd + 1, hd + 6, 0.04, 0.06);
    shared.plain.color(0x2f6f78);
    shared.plain.box(P, -6, 6, hd, hd + 2.4, 3.05, 3.3);
    shared.plain.color(0xc9ced3);
    for (const a of [-5.6, 5.6]) shared.plain.box(P, a - 0.08, a + 0.08, hd + 2.2, hd + 2.36, 0.3, 3.05);
    const flags = [
      [0x1f3f8f, 0x1f3f8f, 0x1f3f8f],
      [0x111111, 0xd0202f, 0xf3c300],
      [0xffffff, 0x2f6f78, 0xffffff],
    ];
    flags.forEach((cols, i) => {
      const a = -width / 2 - 2.5 + i * 1.6;
      const f = hd + forecourt - 1.2;
      shared.plain.color(0xd8dcdf);
      shared.plain.box(P, a - 0.05, a + 0.05, f - 0.05, f + 0.05, 0, 8);
      cols.forEach((c, k) => {
        shared.plain.color(c);
        shared.plain.box(P, a + 0.06, a + 0.1, f - 0.02, f + 0.02, 7.6 - (k + 1) * 0.6, 7.6 - k * 0.6);
        shared.plain.box(P, a + 0.06, a + 1.3, f - 0.015, f + 0.015, 7.6 - (k + 1) * 0.6, 7.6 - k * 0.6);
      });
    });
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = '#2f6f78';
    g.fillRect(0, 0, 1024, 96);
    g.fillStyle = '#ffffff';
    g.font = 'bold 46px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PRÜFSTELLE · Fahrerlaubnisprüfung', 512, 50);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 1.09),
      new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c) }),
    );
    const q = P(0, hd + 0.12, 3.95);
    sign.position.set(q[0], q[1], q[2]);
    sign.rotation.y = Math.atan2(b.fx, b.fz);
    scene.add(sign);
  }
  function lod2Chunk(x, z) {
    const key = Math.floor(x / 256) + ',' + Math.floor(z / 256);
    if (!lod2Chunks.has(key))
      lod2Chunks.set(key, {
        win: new GeoB(),
        winS: new GeoB(),
        brick: new GeoB(),
        shop: new GeoB(),
        roof: new GeoB(),
        plain: new GeoB(),
        clad: new GeoB(),
        wire: new GeoB(),
        hedge: new GeoB(),
      });
    return lod2Chunks.get(key);
  }
  function obbClear(x, z, hl, hw, c, s) {
    const r = hl + hw;
    for (const e of M.edgeList) {
      const b = e.bb;
      if (x < b[0] - r || x > b[1] + r || z < b[2] - r || z > b[3] + r) continue;
      for (const i of [-1, -0.5, 0, 0.5, 1])
        for (const j of [-1, -0.5, 0, 0.5, 1])
          if (e.poly.project(x + c * hl * i - s * hw * j, z + s * hl * i + c * hw * j).dist < e.hw + (e.sw || 0))
            return false;
    }
    return true;
  }
  function realBuildings(data) {
    const flatTop = [0x77797b, 0x6d7074, 0x85878a, 0x7c7b76];
    const hallWalls = [0x9aa3aa, 0xa9ada9, 0xa39f94, 0x87929b, 0xb4b6b2, 0x929a8f, 0xb9b4a6];
    for (const [use, [x, z, hl, hw, ang], packedWalls, packedRoofs] of data.parts) {
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const unpack = (a) => {
        const out = [];
        for (let i = 0; i + 2 < a.length; i += 3) out.push(x + a[i] / 10, a[i + 1] / 10, z + a[i + 2] / 10);
        return out;
      };
      const walls = packedWalls.map(unpack);
      const roofs = packedRoofs.map(unpack);
      const G = lod2Chunk(x, z);
      blds.push({ x, z, r: Math.hypot(hl, hw) });
      footprints.push(footprint(x, z, c, s, hl * 2, hw * 2));
      if (obbClear(x, z, hl, hw, c, s)) OBST.push({ x, z, hl, hw, c, s });
      const hash = (k) => wallSeed({ x, z }, k, 1);
      const pickOf = (list, k) => list[Math.floor(hash(k) * list.length)];
      if (use === 's') {
        sitePart(walls, roofs, G);
        continue;
      }
      const hall = use !== 'r' && hl * hw > 110;
      if (hall) {
        hallPart(walls, roofs, G, pickOf(hallWalls, 1), use === 'i' ? 0 : 9, pickOf(flatTop, 6));
        continue;
      }
      const shade = 0.92 + hash(3) * 0.12;
      const style = hash(7) < (use === 'r' ? 0.24 : 0.14) ? 'brick' : use === 'r' && hash(5) < 0.35 ? 'winS' : 'win';
      const g = G[style];
      const wc = style === 'brick' ? pickOf([0xffffff, 0xf2e6e0, 0xe8dcd4, 0xfff4ea], 2) : pickOf(wallC, 2);
      g.color(wc, shade);
      g.seed = hash(0);
      const part = { x, z, hl, hw, c, s, use, hash, wc, shade, fronts: [] };
      for (const w of walls) {
        const p = corners(w);
        const n = facing(p);
        const h = Math.hypot(n.x, n.z) || 1;
        const ux = -n.z / h;
        const uz = n.x / h;
        const t = p.map((q) => q[0] * ux + q[2] * uz);
        const t0 = Math.min(...t);
        const L = Math.max(0.1, Math.max(...t) - t0);
        const nu = Math.max(1, Math.round(L / 3));
        const tops = p.filter((q) => q[1] > 0).map((q) => q[1]);
        const top = tops.length ? Math.min(...tops) : 3;
        const floors = Math.max(1, Math.round((top - 0.3) / 3));
        const fh = Math.max(2.6, (top - 0.3) / floors);
        fill(
          g,
          p,
          p.map((q, i) => [t[i], q[1]]),
          p.map((q, i) => [(((t[i] - t0) / L) * nu) / 2, (q[1] - 0.3) / fh / 2]),
        );
        const foot = p.filter((q) => q[1] < 0);
        if (foot.length !== 2 || L < 2) continue;
        const [A, B] =
          foot[0][0] * ux + foot[0][2] * uz <= foot[1][0] * ux + foot[1][2] * uz ? foot : [foot[1], foot[0]];
        const ox = (n.x / h) * 0.02;
        const oz = (n.z / h) * 0.02;
        G.plain.color(0x8d877c, shade);
        G.plain.quad(
          [A[0] + ox, -0.3, A[2] + oz],
          [B[0] + ox, -0.3, B[2] + oz],
          [B[0] + ox, 0.32, B[2] + oz],
          [A[0] + ox, 0.32, A[2] + oz],
        );
        if (L >= 4 && top >= 2.5) part.fronts.push({ A, B, nx: n.x / h, nz: n.z / h, ux, uz, L, nu, floors, fh, top });
      }
      if (part.fronts.length) realParts.push(part);
      const tile = pickOf(look.roofs || roofC, 4);
      for (const r of roofs) {
        const p = corners(r);
        const n = facing(p);
        const flat = p.map((q) => [q[0], q[2]]);
        if (n.y > 0.97) {
          G.plain.color(pickOf(flatTop, 6), shade);
          fill(
            G.plain,
            p,
            flat,
            p.map(() => [0, 0]),
          );
          G.plain.color(pickOf(wallC, 2), shade * 0.97);
          for (let i = 0; i < p.length; i++) {
            const a = p[i];
            const b = p[(i + 1) % p.length];
            G.plain.quad(a, b, [b[0], b[1] + 0.4, b[2]], [a[0], a[1] + 0.4, a[2]]);
          }
          continue;
        }
        const h = Math.hypot(n.x, n.z) || 1;
        const dx = n.x / h;
        const dz = n.z / h;
        if (use === 'r' && !part.chimney && hash(9) < 0.6) {
          part.chimney = true;
          const v = p.reduce((m, q) => (q[1] > m[1] ? q : m), p[0]);
          const cx = p.reduce((m, q) => m + q[0], 0) / p.length;
          const cz = p.reduce((m, q) => m + q[2], 0) / p.length;
          const kx = v[0] + (cx - v[0]) * 0.3;
          const kz = v[2] + (cz - v[2]) * 0.3;
          G.plain.color(hash(10) < 0.5 ? 0x8a4a3a : 0x6f6b66);
          G.plain.box((a, f, y) => [kx + a, y, kz + f], -0.28, 0.28, -0.28, 0.28, v[1] - 1.2, v[1] + 0.7);
          G.plain.color(0x3a3a3a);
          G.plain.box((a, f, y) => [kx + a, y, kz + f], -0.33, 0.33, -0.33, 0.33, v[1] + 0.7, v[1] + 0.82);
        }
        G.roof.color(tile, 0.8 + 0.2 * Math.abs(dx * 0.6 + dz * 0.8));
        fill(
          G.roof,
          p,
          flat,
          p.map((q) => [(q[0] * -dz + q[2] * dx) / 2.2, (q[0] * dx + q[2] * dz) / n.y / 1.6]),
        );
      }
    }
    if (data.ground) realGround(data.ground);
  }
  function realGround(ground) {
    const LEVEL = {
      yard: [0x5c5c5a, -0.05],
      green: [0x6c9a4c, -0.048],
      wood: [0x4d6b38, -0.047],
      water: [0x5b7d8f, -0.046],
      pitch: [0x5a9442, -0.045],
      parking: [0x54575b, -0.04],
    };
    const edge = { yard: 0x7d7b76, parking: 0x8e8b84 };
    const pts = (a) => {
      const out = [];
      for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
      return out;
    };
    const strip = (g, a, b, w, y) => {
      const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
      const rx = (-(b[1] - a[1]) / L) * (w / 2);
      const rz = ((b[0] - a[0]) / L) * (w / 2);
      g.quad(
        [a[0] - rx, y, a[1] - rz],
        [b[0] - rx, y, b[1] - rz],
        [b[0] + rx, y, b[1] + rz],
        [a[0] + rx, y, a[1] + rz],
      );
    };
    const woods = [];
    for (const [kind, [colour, y]] of Object.entries(LEVEL))
      for (const flat of ground[kind] || []) {
        const poly = pts(flat);
        if (poly.length < 3) continue;
        const g = lod2Chunk(poly[0][0], poly[0][1]).plain;
        g.color(colour);
        fill(
          g,
          poly.map(([x, z]) => [x, y, z]),
          poly,
          poly.map(() => [0, 0]),
        );
        if (edge[kind]) {
          g.color(edge[kind]);
          for (let i = 0; i < poly.length; i++) strip(g, poly[i], poly[(i + 1) % poly.length], 0.3, y + 0.004);
        }
        if (kind === 'wood') woods.push(poly);
      }
    for (const { kind, width, y } of [
      { kind: 'service', width: 4.6, y: -0.035 },
      { kind: 'lane', width: 3.2, y: -0.034 },
    ])
      for (const flat of ground[kind] || []) {
        const line = pts(flat);
        const g = lod2Chunk(line[0][0], line[0][1]).plain;
        g.color(0x55585c);
        for (let i = 1; i < line.length; i++) {
          strip(g, line[i - 1], line[i], width, y);
        }
      }
    const inPoly = (x, z, poly) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[j];
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
      }
      return c;
    };
    let budget = 1500;
    for (const poly of woods) {
      const xs = poly.map((q) => q[0]);
      const zs = poly.map((q) => q[1]);
      for (let x = Math.min(...xs) + 4; x < Math.max(...xs) && budget > 0; x += 9)
        for (let z = Math.min(...zs) + 4; z < Math.max(...zs) && budget > 0; z += 9) {
          const jx = x + (wallSeed({ x, z }, 1, 2) - 0.5) * 6;
          const jz = z + (wallSeed({ x, z }, 2, 1) - 0.5) * 6;
          if (
            !inPoly(jx, jz, poly) ||
            nearRoad(jx, jz, 1.5) ||
            blds.some(jx, jz, 0, (o) => hyp(o.x - jx, o.z - jz) < o.r * 0.7)
          )
            continue;
          parkTrees.push({
            x: jx,
            z: jz,
            k: 0.7 + wallSeed({ x, z }, 3, 3) * 0.4,
            sp: Math.floor(wallSeed({ x, z }, 4, 4) * 3),
          });
          budget--;
        }
    }
    for (let i = 0; i + 1 < (ground.trees || []).length; i += 2) {
      const x = ground.trees[i];
      const z = ground.trees[i + 1];
      if (!blds.some(x, z, 0, (o) => hyp(o.x - x, o.z - z) < o.r * 0.6)) parkTrees.push({ x, z, k: 0.85, sp: 1 });
    }
    const run = (kind, width, draw) => {
      const clear = roadsClear(M, width / 2 + 0.15);
      for (const flat of ground[kind] || [])
        for (const [a, b] of clipLine(pts(flat), clear)) {
          const L = hyp(b[0] - a[0], b[1] - a[1]);
          const ux = (b[0] - a[0]) / L;
          const uz = (b[1] - a[1]) / L;
          const H = (u, f, y) => [a[0] + ux * u - uz * f, y, a[1] + uz * u + ux * f];
          draw(lod2Chunk(a[0], a[1]), L, H, a);
        }
    };
    run('wall', 0.25, (G, L, H) => {
      G.plain.color(0xb8b1a4);
      G.plain.box(H, 0, L, -0.125, 0.125, 0, 1.6);
    });
    run('fence', 0.05, (G, L, H) => {
      G.plain.color(0x3a4239);
      const posts = Math.max(1, Math.round(L / 2.5));
      for (let k = 0; k <= posts; k++) {
        const u = (L * k) / posts;
        G.plain.box(H, u - 0.03, u + 0.03, -0.03, 0.03, 0, 1.65);
      }
      G.plain.box(H, 0, L, -0.015, 0.015, 1.56, 1.6);
      G.wire.color(0xffffff);
      G.wire.quadUV(H(0, 0, 0.05), H(L, 0, 0.05), H(L, 0, 1.56), H(0, 0, 1.56), 0, 0.05, L, 1.56);
    });
    run('hedge', 0.8, (G, L, H, a) => {
      const g = G.hedge;
      const T = 1.25;
      const top = 1.3;
      const shoulder = 1.05;
      const side = 0.4;
      const crown = 0.26;
      g.color(0xe6f2dc, 0.9 + wallSeed({ x: a[0], z: a[1] }, 5, 5) * 0.15);
      for (const sd of [-1, 1]) {
        g.quadUV(
          H(0, sd * side, 0),
          H(L, sd * side, 0),
          H(L, sd * side, shoulder),
          H(0, sd * side, shoulder),
          0,
          0,
          L / T,
          shoulder / T,
        );
        g.quadUV(
          H(0, sd * side, shoulder),
          H(L, sd * side, shoulder),
          H(L, sd * crown, top),
          H(0, sd * crown, top),
          0,
          shoulder / T,
          L / T,
          top / T,
        );
      }
      g.quadUV(H(0, -crown, top), H(L, -crown, top), H(L, crown, top), H(0, crown, top), 0, 0, L / T, (2 * crown) / T);
      for (const u of [0, L]) {
        g.quadUV(
          H(u, -side, 0),
          H(u, side, 0),
          H(u, side, shoulder),
          H(u, -side, shoulder),
          0,
          0,
          (2 * side) / T,
          shoulder / T,
        );
        g.quadUV(
          H(u, -side, shoulder),
          H(u, side, shoulder),
          H(u, crown, top),
          H(u, -crown, top),
          0,
          shoulder / T,
          (2 * side) / T,
          top / T,
        );
      }
    });
  }
  function realFronts(data) {
    const ground = data.ground || {};
    const shops = ground.shops || [];
    const paved = polygonSet(
      (ground.parking || []).map((a) => {
        const out = [];
        for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
        return out;
      }),
    );
    const streets = M.edgeList.filter((e) => e.town && !e.lot && e.sw);
    for (const part of realParts) {
      const fronts = [];
      for (const f of part.fronts) {
        const mx = (f.A[0] + f.B[0]) / 2;
        const mz = (f.A[2] + f.B[2]) / 2;
        let best = null;
        for (const e of streets) {
          const bb = e.bb;
          if (mx < bb[0] - 30 || mx > bb[1] + 30 || mz < bb[2] - 30 || mz > bb[3] + 30) continue;
          const pr = e.poly.project(mx, mz);
          const q = e.poly.at(pr.s);
          const L = hyp(q.x - mx, q.z - mz) || 1;
          const look = (f.nx * (q.x - mx) + f.nz * (q.z - mz)) / L;
          const along = Math.abs(f.ux * q.dx + f.uz * q.dz);
          const back = pr.dist - e.hw - e.sw;
          if (look < 0.8 || along < 0.8 || back < -0.6 || back > 22) continue;
          const square = along > 0.96;
          if (pr.s < e.trimA + 2 || pr.s > e.len - e.trimB - 2) continue;
          if (!best || pr.dist < best.d) best = { e, d: pr.dist, s: pr.s, side: pr.d > 0 ? 1 : -1, back, square };
        }
        if (best) fronts.push({ ...f, ...best, mx, mz });
      }
      if (!fronts.length) continue;
      fronts.sort((a, b) => b.L - a.L);
      let poi = -2;
      for (let i = 0; i + 2 < shops.length; i += 3)
        if (
          Math.abs((shops[i] - part.x) * part.c + (shops[i + 1] - part.z) * part.s) < part.hl + 4 &&
          Math.abs(-(shops[i] - part.x) * part.s + (shops[i + 1] - part.z) * part.c) < part.hw + 4
        )
          poi = shops[i + 2];
      fronts.forEach((f, k) => realFront(part, f, k === 0 ? poi : -2, paved));
    }
    for (const r of rows) r.list.sort((a, b) => a.s0 - b.s0);
    for (let i = 0; i + 1 < (ground.stops || []).length; i += 2) {
      const x = ground.stops[i];
      const z = ground.stops[i + 1];
      let best = null;
      for (const e of streets) {
        const pr = e.poly.project(x, z);
        if (pr.dist < 22 && (!best || pr.dist < best.pr.dist)) best = { e, pr };
      }
      if (!best || best.e.bus) continue;
      const { e, pr } = best;
      const sd = pr.d > 0 ? 1 : -1;
      const s = clampS(pr.s, e.trimA + 9, e.len - e.trimB - 9);
      if (s == null) continue;
      const q = e.poly.at(s);
      const o = e.hw + e.sw - 0.8;
      const sx = q.x - q.dz * sd * o;
      const sz = q.z + q.dx * sd * o;
      if (!footprintFree(footprint(sx, sz, q.dx, q.dz, 4, 1.6))) continue;
      const ry = Math.atan2(q.dz * sd, -q.dx * sd);
      put('shelter', sx, sz, ry);
      put('shelter_glass', sx, sz, ry);
      put('shelter_lit', sx, sz, ry);
      footprints.push(footprint(sx, sz, q.dx, q.dz, 4, 1.6));
    }
  }
  function clampS(v, a, b) {
    return a > b ? null : v < a ? a : v > b ? b : v;
  }
  function realFront(part, f, poi, paved) {
    const e = f.e;
    const hw = f.L / 2;
    const dp = 8;
    const hd = dp / 2;
    const b = {
      x: f.mx - f.nx * hd,
      z: f.mz - f.nz * hd,
      ax: f.ux,
      az: f.uz,
      fx: f.nx,
      fz: f.nz,
      w: f.L,
      dp,
      floors: f.floors,
      urban: e.kind === 'main',
      mid: e.kind === 'town',
      zone: !!e.zone,
      front: f.d,
      sd: e.hw + e.sw,
      hedge: false,
      s0: f.s - hw,
      s1: f.s + hw,
      bay: false,
      close: f.back < 1.5,
      lk: look,
      real: true,
      shop: false,
    };
    const G = lod2Chunk(b.x, b.z);
    const P = (a, fo, y) => [b.x + b.ax * a + b.fx * fo, y, b.z + b.az * a + b.fz * fo];
    const W = (a, fo) => [b.x + b.ax * a + b.fx * fo, b.z + b.az * a + b.fz * fo];
    const ry = Math.atan2(b.fx, b.fz);
    const hash = (k) => wallSeed({ x: f.mx, z: f.mz }, k, 3);
    const col = (i) => (i + 0.5) * (f.L / f.nu) - hw;
    const residential = part.use === 'r';
    const shop =
      poi > -2 ||
      (!residential && part.use !== 'i' && e.kind !== 'zone' && f.back < 4 && hash(1) < 0.55) ||
      (residential && e.kind === 'main' && f.back < 2 && f.floors >= 3 && hash(1) < 0.35);
    let da = null;
    if (shop && f.L >= 5) {
      b.shop = true;
      b.si = poi >= 0 ? poi : Math.floor(hash(2) * SHOPS.length);
      G.shop.seed = hash(4);
      G.shop.color([0xffffff, 0xf2e3c0, 0xd9e6ee, 0xf3d9d0][Math.floor(hash(3) * 4)]);
      G.shop.quad(
        P(-hw, hd + 0.03, 0.3),
        P(hw, hd + 0.03, 0.3),
        P(hw, hd + 0.03, 3.3),
        P(-hw, hd + 0.03, 3.3),
        f.nu,
        1,
      );
      if (hash(5) < 0.6) {
        const aw = [0x9c2f2a, 0x2d5c88, 0x2f6b46, 0xc28a1e, 0x444a52][Math.floor(hash(6) * 5)];
        const span = Math.min(f.L - 0.6, 12);
        const folds = Math.max(4, Math.round(span / 0.42));
        const step = span / folds;
        const striped = hash(7) > 0.45;
        for (let k = 0; k < folds; k++) {
          const l = -span / 2 + k * step;
          const r = l + step;
          G.plain.color(striped && k % 2 ? 0xe4d9bf : aw);
          G.plain.quad(P(l, hd, 3.12), P(r, hd, 3.12), P(r, hd + 0.75, 2.95), P(l, hd + 0.75, 2.95));
          G.plain.quad(P(l, hd + 0.75, 2.95), P(r, hd + 0.75, 2.95), P(r, hd + 0.75, 2.79), P(l, hd + 0.75, 2.79));
        }
      }
      const entrance = col(Math.floor(hash(8) * f.nu));
      G.plain.color(0x363b3c);
      G.plain.box(P, entrance - 0.63, entrance + 0.63, hd, hd + 0.08, 0.13, 2.53);
      G.plain.color(0x536771);
      G.plain.box(P, entrance - 0.55, entrance + 0.55, hd + 0.08, hd + 0.095, 0.37, 2.44);
      const sw = Math.min(f.L - 1.4, 5.5);
      const sa = (hash(9) - 0.5) * Math.max(0, f.L - 1.4 - sw);
      const fl = b.ax * b.fz - b.az * b.fx < 0;
      shared.sign.color(0xffffff);
      shared.sign.quadUV(
        P(sa - sw / 2, hd + 0.09, 3.2),
        P(sa + sw / 2, hd + 0.09, 3.2),
        P(sa + sw / 2, hd + 0.09, 3.78),
        P(sa - sw / 2, hd + 0.09, 3.78),
        fl ? 0.98 : 0.02,
        1 - (b.si + 1) / 16 + 0.004,
        fl ? 0.02 : 0.98,
        1 - b.si / 16 - 0.004,
      );
      G.plain.color(0x3a3f45);
      G.plain.box(P, sa - sw / 2 - 0.05, sa + sw / 2 + 0.05, hd, hd + 0.08, 3.15, 3.83);
    } else if (residential || part.use === 'c' || part.use === 'p') {
      da = col(Math.floor(hash(8) * f.nu));
      G.plain.color(0xd9d5cb);
      G.plain.box(P, da - 0.75, da + 0.75, hd, hd + 0.1, 0.3, 2.62);
      G.plain.color(doorC[Math.floor(hash(10) * doorC.length)]);
      G.plain.box(P, da - 0.55, da + 0.55, hd, hd + 0.14, 0.3, 2.45);
      G.plain.color(0x607782);
      G.plain.box(P, da - 0.38, da + 0.12, hd + 0.14, hd + 0.155, 1.36, 2.27);
      b.da = da;
    }
    if (residential && f.floors >= 2 && f.nu >= 2 && hash(11) < (b.urban ? 0.55 : 0.42)) {
      const bc = balC[Math.floor(hash(12) * balC.length)];
      const doorCol = da == null ? -1 : Math.floor((da + hw) / (f.L / f.nu));
      for (let fl = 1; fl < f.floors; fl++)
        for (let i = 0; i < f.nu; i++) {
          if ((i + (f.nu > 3 ? 1 : 0)) % 2 || i === doorCol) continue;
          const w = W(col(i), hd + 0.02);
          put('balcony', w[0], w[1], ry, { y: 0.3 + fl * f.fh - 0.18, c: bc });
          if (wallSeed({ x: w[0], z: w[1] }, fl, i) < 0.18) {
            const w3 = W(col(i) + 0.8, hd + 1.25);
            put('satdish', w3[0], w3[1], ry - 0.3, { y: 0.3 + fl * f.fh + 0.5, s: 0.9 });
          }
        }
    }
    const f0 = hd + f.back - 0.35;
    if (residential && !b.shop && e.kind !== 'main' && f.back >= 2.2 && f.square && f.L >= 6 && da != null) {
      const fp = footprint(...W(0, (hd + 0.4 + f0) / 2), b.ax, b.az, f.L + 2.2, Math.max(0.5, f0 - hd - 0.6));
      let free = footprints.every((o) => apart(o, fp));
      for (let a = -hw; a <= hw && free; a += 1.5)
        for (let fo = hd + 0.6; fo < f0 && free; fo += 1.2) {
          const w = W(a, fo);
          if (paved(w[0], w[1]) || nearRoad(w[0], w[1], -0.3)) free = false;
        }
      if (free) {
        b.hedge = true;
        footprints.push(fp);
        frontGarden(G, b, P, W, ry, hw - 1.4, hd, da);
      }
    }
    if (residential && !b.hedge && !b.shop && da != null && f.back >= 1.2 && f.back < 8) {
      const fb = f0 + 0.05;
      G.plain.color(0xb3ada2);
      G.plain.quad(P(da - 1.6, fb, 0.03), P(da + 1.6, fb, 0.03), P(da + 1.6, hd, 0.03), P(da - 1.6, hd, 0.03));
      const ba = da > 0 ? da - 2.2 : da + 2.2;
      for (let k = 0; k < 2 + (hash(13) < 0.5 ? 1 : 0); k++) {
        const w3 = W(ba + (da > 0 ? -k : k) * 0.68, hd + 0.8);
        if (!paved(w3[0], w3[1]))
          put('wheeliebin', w3[0], w3[1], ry + (hash(14 + k) - 0.5) * 0.3, {
            c: binC[Math.floor(hash(17 + k) * binC.length)],
          });
      }
    }
    const row = rows.find((r) => r.e === e && r.side === f.side);
    if (row) row.list.push(b);
  }
  function sitePart(walls, roofs, G) {
    hallPart(walls, roofs, G, 0xd2d6d9, 2, 0x55595d, 0xe4e4e2);
  }
  function hallPart(walls, roofs, G, wallColour, ribbons, roofColour, parapet) {
    const g = G.plain;
    const clad = !parapet && !ribbons;
    for (const w of walls) {
      const p = corners(w);
      const n = facing(p);
      const h = Math.hypot(n.x, n.z) || 1;
      const flat = p.map((q) => [(q[0] * -n.z + q[2] * n.x) / h, q[1]]);
      const wg = clad ? G.clad : g;
      wg.color(wallColour);
      fill(
        wg,
        p,
        flat,
        flat.map(([u, v]) => [u / 1.2, v / 3]),
      );
      const foot = p.filter((q) => q[1] < 0);
      if (foot.length !== 2) continue;
      const top = Math.min(...p.filter((q) => q[1] > 0).map((q) => q[1]));
      const [A, B] = foot;
      const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
      if (L < 3 || top < 3) continue;
      const ox = (n.x / h) * 0.04;
      const oz = (n.z / h) * 0.04;
      const at = (t, y) => [A[0] + ((B[0] - A[0]) * t) / L + ox, y, A[2] + ((B[2] - A[2]) * t) / L + oz];
      g.color(0x34404a);
      for (let y = 0.95, k = 0; k < ribbons && y + 1.5 < top - 0.5; y += 3.3, k++)
        g.quad(at(0.6, y), at(L - 0.6, y), at(L - 0.6, y + 1.5), at(0.6, y + 1.5));
      g.color(wallColour, 0.8);
      g.quad(at(0, -0.3), at(L, -0.3), at(L, 0.5), at(0, 0.5));
      for (let t = 5; t < L - 1; t += 5)
        g.quad(at(t - 0.04, 0.5), at(t + 0.04, 0.5), at(t + 0.04, top), at(t - 0.04, top));
      g.color(wallColour, 0.88);
      g.quad(at(0, top - 0.35), at(L, top - 0.35), at(L, top), at(0, top));
    }
    for (const r of roofs) {
      const p = corners(r);
      const pitched = facing(p).y < 0.97;
      g.color(roofColour, pitched ? 1.15 : 1);
      fill(
        g,
        p,
        p.map((q) => [q[0], q[2]]),
        p.map(() => [0, 0]),
      );
      if (pitched) continue;
      g.color(parapet || wallColour, parapet ? 1 : 0.9);
      for (let i = 0; i < p.length; i++) {
        const a = p[i];
        const b = p[(i + 1) % p.length];
        g.quad(a, b, [b[0], b[1] + 0.45, b[2]], [a[0], a[1] + 0.45, a[2]]);
      }
    }
  }
  function siteModel(S, lot) {
    const g = shared.plain;
    const W = (x, z, y) => [x, y, z];
    const strip = (a, b, w, y) => {
      const L = hyp(b[0] - a[0], b[1] - a[1]) || 1;
      const rx = (-(b[1] - a[1]) / L) * (w / 2);
      const rz = ((b[0] - a[0]) / L) * (w / 2);
      g.quad(
        [a[0] - rx, y, a[1] - rz],
        [b[0] - rx, y, b[1] - rz],
        [b[0] + rx, y, b[1] + rz],
        [a[0] + rx, y, a[1] + rz],
      );
    };
    const along = (q, fn) => {
      const L = hyp(q.to[0] - q.from[0], q.to[1] - q.from[1]) || 1;
      const ux = (q.to[0] - q.from[0]) / L;
      const uz = (q.to[1] - q.from[1]) / L;
      fn(L, ux, uz, -uz, ux);
    };
    const solid = (pts, h) => {
      const xs = pts.map((q) => q[0]);
      const zs = pts.map((q) => q[1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2;
      const z = (Math.min(...zs) + Math.max(...zs)) / 2;
      const hl = (Math.max(...xs) - Math.min(...xs)) / 2;
      const hw = (Math.max(...zs) - Math.min(...zs)) / 2;
      blds.push({ x, z, r: hyp(hl, hw) });
      footprints.push(footprint(x, z, 1, 0, hl * 2, hw * 2));
      OBST.push({ x, z, hl, hw, c: 1, s: 0 });
      const walls = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        walls.push([a[0], -0.3, a[1], b[0], -0.3, b[1], b[0], h, b[1], a[0], h, a[1]]);
      }
      sitePart(walls, [pts.flatMap((q) => [q[0], h, q[1]])], shared);
    };
    for (const poly of S.apron || []) {
      g.color(S.ground === 'concrete' ? 0x72716c : 0x4d5054);
      fill(
        g,
        poly.map(([x, z]) => W(x, z, -0.025)),
        poly,
        poly.map(() => [0, 0]),
      );
      g.color(0xa8a59d);
      for (let i = 0; i < poly.length; i++) strip(poly[i], poly[(i + 1) % poly.length], 0.3, -0.02);
    }
    g.color(0xe9e9e3);
    for (const b of S.bays || [])
      along(b, (L, ux, uz, rx, rz) => {
        for (let s = 0; s <= L + 0.01; s += 2.5) {
          const p = [b.from[0] + ux * s, b.from[1] + uz * s];
          strip(p, [p[0] + rx * b.depth, p[1] + rz * b.depth], 0.12, -0.012);
        }
        strip(b.from, b.to, 0.12, -0.012);
      });
    if (lot && S.ground === 'concrete')
      for (const d of [-lot.hw, lot.hw])
        for (let s = 0; s < lot.len - lot.trimB; s += 1) {
          const a = lot.poly.at(s);
          const b = lot.poly.at(Math.min(s + 1, lot.len - lot.trimB));
          strip([a.x - a.dz * d, a.z + a.dx * d], [b.x - b.dz * d, b.z + b.dx * d], 0.12, -0.012);
        }
    if (lot && lot.bay) {
      const side = lot.bay.side;
      const off = (s, d) => {
        const q = lot.poly.at(s);
        return [q.x - q.dz * side * d, q.z + q.dx * side * d];
      };
      for (const s of [lot.bay.s0, lot.bay.s1]) strip(off(s, lot.hw + 0.1), off(s, lot.hw + 2.5), 0.12, -0.012);
      for (let s = lot.bay.s0; s < lot.bay.s1; s += 1)
        strip(off(s, lot.hw + 2.5), off(s + 1, lot.hw + 2.5), 0.12, -0.012);
    }
    for (const b of S.blocks || []) solid(b.pts, b.h);
    for (const d of S.doors || [])
      along(d, (L, ux, uz, rx, rz) => {
        const at = (t, y) => [d.from[0] + ux * t + rx * 0.05, y, d.from[1] + uz * t + rz * 0.05];
        g.color(0x9ba1a7);
        g.quad(at(0, 0), at(L, 0), at(L, d.h), at(0, d.h));
        g.color(0x7d838a);
        for (let y = 0.6; y < d.h; y += 0.6) {
          const lift = (t, k) => [at(t, k)[0] + rx * 0.02, k, at(t, k)[2] + rz * 0.02];
          g.quad(lift(0, y - 0.04), lift(L, y - 0.04), lift(L, y + 0.04), lift(0, y + 0.04));
        }
        g.color(0x5a6068);
        g.quad(at(-0.15, d.h), at(L + 0.15, d.h), at(L + 0.15, d.h + 0.25), at(-0.15, d.h + 0.25));
      });
    for (const c of S.canopies || []) {
      g.color(0xdfe2e4);
      for (const y of [c.h, c.h + 0.3])
        fill(
          g,
          c.pts.map(([x, z]) => W(x, z, y)),
          c.pts,
          c.pts.map(() => [0, 0]),
        );
      for (let i = 0; i < c.pts.length; i++) {
        const a = c.pts[i];
        const b = c.pts[(i + 1) % c.pts.length];
        g.quad(W(a[0], a[1], c.h), W(b[0], b[1], c.h), W(b[0], b[1], c.h + 0.3), W(a[0], a[1], c.h + 0.3));
      }
      g.color(0xaab0b5);
      for (const [x, z] of c.pts.slice(2)) g.box(W, x - 0.08, x + 0.08, z - 0.08, z + 0.08, 0, c.h);
    }
    for (const [x, z] of S.flags || []) {
      g.color(0xd8dcdf);
      g.box(W, x - 0.05, x + 0.05, z - 0.05, z + 0.05, 0, 8);
      g.color(0xf4f4f1);
      g.quad(W(x + 0.06, z, 7.6), W(x + 1.3, z, 7.6), W(x + 1.3, z, 6.8), W(x + 0.06, z, 6.8));
    }
    for (const line of S.fences || [])
      along({ from: line[0], to: line[1] }, (L, ux, uz) => {
        const P = (t) => [line[0][0] + ux * t, line[0][1] + uz * t];
        g.color(0x2d3a32);
        for (let t = 0; t <= L + 0.01; t += 2.5) {
          const [x, z] = P(Math.min(t, L));
          g.box(W, x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, 1.9);
        }
        for (const y of [0.1, 1.85]) {
          const a = P(0);
          const b = P(L);
          g.quad(W(a[0], a[1], y), W(b[0], b[1], y), W(b[0], b[1], y + 0.05), W(a[0], a[1], y + 0.05));
        }
        for (let t = 0.1; t < L; t += 0.2) {
          const [x, z] = P(t);
          g.quad(
            W(x, z, 0.1),
            W(x + ux * 0.03, z + uz * 0.03, 0.1),
            W(x + ux * 0.03, z + uz * 0.03, 1.85),
            W(x, z, 1.85),
          );
        }
      });
    for (const line of S.hedges || [])
      along({ from: line[0], to: line[1] }, (L, ux, uz, rx, rz) => {
        g.color(0x3d6630);
        const c = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
        const H = (a, f, y) => [c[0] + ux * a + rx * f, y, c[1] + uz * a + rz * f];
        g.box(H, -L / 2, L / 2, -0.5, 0.5, 0, 1.4);
      });
    for (const [x, z] of S.trees || []) parkTrees.push({ x, z, k: 0.85, sp: 1 });
    for (const q of yardLamps(M, lot, S, realBoxes))
      if (footprintFree(footprint(q.x, q.z, 1, 0, 0.6, 0.6))) put('lamp_led', q.x, q.z, q.ry);
    const sg = new GeoB();
    sg.color(0xffffff);
    for (const q of S.signs || [])
      along(q, (L, ux, uz, rx, rz) => {
        const at = (t, y) => [q.from[0] + ux * t + rx * 0.08, y, q.from[1] + uz * t + rz * 0.08];
        sg.quadUV(at(0, q.y - 0.5), at(L, q.y - 0.5), at(L, q.y + 0.5), at(0, q.y + 0.5), 0, 0, 1, 1);
      });
    if (sg.n) {
      const m = sg.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, map: signTexture('PRÜFSTELLE') }));
      m.castShadow = false;
      scene.add(m);
    }
  }
  function house(b) {
    const G = houseGeometry(b);
    const P = (a, f, y) => [b.x + b.ax * a + b.fx * f, y, b.z + b.az * a + b.fz * f];
    const W = (a, f) => [b.x + b.ax * a + b.fx * f, b.z + b.az * a + b.fz * f];
    const ry = Math.atan2(b.fx, b.fz);
    const hw = b.w / 2;
    const hd = b.dp / 2;
    const H = b.floors * 3 + 0.3;
    const walls = b.lk.walls || wallC;
    let wc = walls[Math.floor(wr(0, walls.length))];
    const shade = wr(0.92, 1.04);
    let g = b.zone && W3.wrng() < 0.55 ? G.winS : G.win;
    const nu = Math.max(2, Math.round(b.w / 3));
    const nd = Math.max(2, Math.round(b.dp / 3.2));
    if (g === G.win && !b.zone && R2() < (b.lk.brick || (b.urban ? 0.22 : 0.3))) {
      g = G.brick;
      wc = pick([0xffffff, 0xf2e6e0, 0xe8dcd4, 0xfff4ea]);
    }
    const timber = R2() < b.lk.timber;
    const flat = !b.urban && R2() < b.lk.flat;
    if (timber) {
      g = G.win;
      wc = pick([0xf6efdc, 0xf2e6c8, 0xeee3cc, 0xf4ecdf]);
    }
    const wall = (geo, a0, f0, a1, f1, y0, y1, u, v, k) => {
      geo.color(wc, shade * (k || 1));
      geo.seed = wallSeed(b, a0, f0);
      geo.quad(P(a0, f0, y0), P(a1, f1, y0), P(a1, f1, y1), P(a0, f0, y1), u / 2, v / 2);
    };
    G.plain.color(0x8d877c);
    G.plain.box(P, -hw - 0.04, hw + 0.04, -hd - 0.04, hd + 0.04, 0, 0.32);
    let da = null;
    let shop = false;
    const streetWall = (base) => {
      if (!shop && g !== G.brick) {
        wall(g, -hw, hd, hw, hd, base, H, nu, b.floors);
        return;
      }
      const bay = b.w / nu;
      const recess = wallSeed(b, 7, 3) * 0.06 + 0.1;
      g.color(wc, shade);
      g.seed = wallSeed(b, -hw, hd);
      const panel = (left, right, bottom, top, depth = hd) =>
        g.quadUV(
          P(left, depth, bottom),
          P(right, depth, bottom),
          P(right, depth, top),
          P(left, depth, top),
          (left + hw) / (2 * bay),
          (bottom - base) / 6,
          (right + hw) / (2 * bay),
          (top - base) / 6,
        );
      const reveal = G.trim;
      reveal.color(wc, shade * 0.8);
      for (let floor = base; floor < H - 0.1; floor += 3) {
        const bottom = floor + 3 * (1 - 184 / 256);
        const top = floor + 3 * (1 - 56 / 256);
        panel(-hw, hw, floor, bottom);
        panel(-hw, hw, top, floor + 3);
        let pier = -hw;
        for (let i = 0; i < nu; i++) {
          const left = -hw + (i + 78 / 256) * bay;
          const right = left + (100 / 256) * bay;
          if (floor === base && da != null && da > left && da < right) continue;
          panel(pier, left, bottom, top);
          panel(left, right, bottom, top, hd - recess);
          const opening = [
            [left, bottom],
            [right, bottom],
            [right, top],
            [left, top],
          ];
          for (let edge = 0; edge < 4; edge++) {
            const [x, y] = opening[edge];
            const [nx, ny] = opening[(edge + 1) % 4];
            reveal.quad(P(x, hd, y), P(nx, hd, ny), P(nx, hd - recess, ny), P(x, hd - recess, y));
          }
          pier = right;
        }
        panel(pier, hw, bottom, top);
      }
    };
    if ((b.urban && W3.wrng() < b.lk.shops) || (b.mid && b.close && W3.wrng() < (b.lk.midShops || 0))) {
      shop = true;
      b.shop = true;
      G.shop.seed = wallSeed(b, 1, 2);
      G.shop.color([0xffffff, 0xf2e3c0, 0xd9e6ee, 0xf3d9d0][Math.floor(wr(0, 4))]);
      G.shop.quad(P(-hw, hd, 0.3), P(hw, hd, 0.3), P(hw, hd, 3.3), P(-hw, hd, 3.3), nu, 1);
      const aw = [0x9c2f2a, 0x2d5c88, 0x2f6b46, 0xc28a1e, 0x444a52][Math.floor(wr(0, 5))];
      const folds = Math.max(4, Math.round((b.w - 0.6) / 0.42));
      const stripWidth = (b.w - 0.6) / folds;
      const striped = wallSeed(b, 4, 1) > 0.45;
      for (let strip = 0; strip < folds; strip++) {
        const left = -hw + 0.3 + strip * stripWidth;
        const right = left + stripWidth;
        G.plain.color(striped && strip % 2 ? 0xe4d9bf : aw);
        G.plain.quad(P(left, hd, 3.12), P(right, hd, 3.12), P(right, hd + 0.75, 2.95), P(left, hd + 0.75, 2.95));
        G.plain.quad(
          P(left, hd + 0.75, 2.95),
          P(right, hd + 0.75, 2.95),
          P(right, hd + 0.75, 2.79),
          P(left, hd + 0.75, 2.79),
        );
      }
      const entrance = -hw + b.w / (2 * nu);
      G.plain.color(0x363b3c);
      G.plain.box(P, entrance - 0.63, entrance + 0.63, hd, hd + 0.08, 0.13, 2.53);
      G.plain.color(0x536771);
      G.plain.box(P, entrance - 0.55, entrance + 0.55, hd + 0.08, hd + 0.095, 0.37, 2.44);
      G.plain.color(0xc4c4b9);
      G.plain.box(P, entrance + 0.38, entrance + 0.42, hd + 0.096, hd + 0.16, 1.02, 1.45);
      const si = (b.si = Math.floor(R2() * SHOPS.length));
      const sw = Math.min(b.w - 1.4, 5.5);
      const sa = rr(-hw + 0.7 + sw / 2, hw - 0.7 - sw / 2);
      const fl = b.ax * b.fz - b.az * b.fx < 0;
      const u0 = fl ? 0.98 : 0.02;
      const u1 = fl ? 0.02 : 0.98;
      G.sign.color(0xffffff);
      G.sign.quadUV(
        P(sa - sw / 2, hd + 0.06, 3.2),
        P(sa + sw / 2, hd + 0.06, 3.2),
        P(sa + sw / 2, hd + 0.06, 3.78),
        P(sa - sw / 2, hd + 0.06, 3.78),
        u0,
        1 - (si + 1) / 16 + 0.004,
        u1,
        1 - si / 16 - 0.004,
      );
      G.plain.color(0x3a3f45);
      G.plain.box(P, sa - sw / 2 - 0.05, sa + sw / 2 + 0.05, hd, hd + 0.05, 3.15, 3.83);
      streetWall(3.3);
    } else {
      da = (Math.floor(wr(0, nu)) + 0.5) * (b.w / nu) - hw;
      streetWall(0.3);
      G.plain.color(0xd9d5cb);
      G.plain.box(P, da - 0.75, da + 0.75, hd, hd + 0.1, 0.3, 2.62);
      G.plain.color(doorC[Math.floor(wr(0, doorC.length))]);
      G.plain.box(P, da - 0.55, da + 0.55, hd, hd + 0.14, 0.3, 2.45);
      G.plain.color(0x607782);
      G.plain.box(P, da - 0.38, da + 0.12, hd + 0.14, hd + 0.155, 1.36, 2.27);
      G.plain.color(0xb7b5ac);
      G.plain.box(P, da + 0.31, da + 0.36, hd + 0.14, hd + 0.21, 1.24, 1.45);
      G.plain.box(P, da + 0.18, da + 0.36, hd + 0.19, hd + 0.23, 1.37, 1.41);
      G.plain.color(0xa9a59c);
      G.plain.box(P, da - 0.9, da + 0.9, hd, hd + 0.7, 0, 0.3);
      G.plain.color(0x7d8288);
      G.plain.box(P, da - 0.95, da + 0.95, hd, hd + 1.0, 2.7, 2.78);
      G.plain.color(0xe9e9e4);
      G.plain.box(P, da + 0.7, da + 0.84, hd, hd + 0.04, 1.3, 1.6);
    }
    {
      const T = G.trim;
      const bw = b.w / nu;
      const y0 = shop ? 3.3 : 0.3;
      const nf = shop ? b.floors - 1 : b.floors;
      const px = (q) => (q / 256) * 3;
      const ww = (bw * 100) / 256;
      const fy = (q) => 3 - px(q);
      const part = (a0, a1, f0, f1, y0, y1, faces) => {
        if (faces.includes('f')) T.quad(P(a0, f1, y0), P(a1, f1, y0), P(a1, f1, y1), P(a0, f1, y1));
        if (faces.includes('t')) T.quad(P(a0, f1, y1), P(a1, f1, y1), P(a1, f0, y1), P(a0, f0, y1));
        if (faces.includes('b')) T.quad(P(a0, f0, y0), P(a1, f0, y0), P(a1, f1, y0), P(a0, f1, y0));
        if (faces.includes('l')) T.quad(P(a0, f0, y0), P(a0, f1, y0), P(a0, f1, y1), P(a0, f0, y1));
        if (faces.includes('r')) T.quad(P(a1, f1, y0), P(a1, f0, y0), P(a1, f0, y1), P(a1, f1, y1));
      };
      for (let k = 0; k < nf; k++)
        for (let i = 0; i < nu; i++) {
          const ac = -hw + (i + 0.5) * bw;
          const yb = y0 + 3 * k;
          if (da != null && k === 0 && Math.abs(ac - da) < bw * 0.5) continue;
          const s12 = (bw * 12) / 256;
          const s8 = (bw * 8) / 256;
          const t = yb + fy(48);
          const bt = yb + fy(190);
          const L = ac - ww / 2;
          const R = ac + ww / 2;
          T.color(0xd3cec3);
          part(L - s12, R + s12, hd - 0.01, hd + 0.14, yb + fy(199), bt, 'ftblr');
          T.color(g === G.brick ? 0xd9d2c6 : 0xe4e0d6, shade);
          part(L - s8, R + s8, hd - 0.01, hd + 0.07, t - px(7), t, 'fb');
          part(L - s8, L - s8 * 0.35, hd - 0.01, hd + 0.07, bt, t - px(7), 'fr');
          part(R + s8 * 0.35, R + s8, hd - 0.01, hd + 0.07, bt, t - px(7), 'fl');
        }
    }
    wall(g, hw, -hd, -hw, -hd, 0.3, H, nu, b.floors, 0.9);
    wall(g, hw, hd, hw, -hd, 0.3, H, nd, b.floors, 0.94);
    wall(g, -hw, -hd, -hw, hd, 0.3, H, nd, b.floors, 0.94);
    if (timber) halfTimber(G, b, P, hw, hd, H, nu, shop);
    if (flat) flatRoof(G, P, hw, hd, H, wc, shade);
    else {
      const o = 0.5;
      const rh = b.dp * (b.urban ? 0.24 : wr(0.3, 0.42)) * b.lk.roofK;
      const roofs = b.lk.roofs || roofC;
      const rc = roofs[Math.floor(wr(0, roofs.length))];
      const ru = b.w / 2.2;
      const rv = Math.hypot(hd + o, rh) / 1.6;
      G.roof.color(rc);
      G.roof.quad(
        P(-hw - o, hd + o, H - 0.12),
        P(hw + o, hd + o, H - 0.12),
        P(hw + o, 0, H + rh),
        P(-hw - o, 0, H + rh),
        ru,
        rv,
      );
      G.roof.color(rc, 0.88);
      G.roof.quad(
        P(hw + o, -hd - o, H - 0.12),
        P(-hw - o, -hd - o, H - 0.12),
        P(-hw - o, 0, H + rh),
        P(hw + o, 0, H + rh),
        ru,
        rv,
      );
      G.plain.color(wc, shade * 0.94);
      G.plain.tri(P(hw, hd, H), P(hw, -hd, H), P(hw, 0, H + rh * (hd / (hd + o))));
      G.plain.tri(P(-hw, -hd, H), P(-hw, hd, H), P(-hw, 0, H + rh * (hd / (hd + o))));
      if (rh > 2.1) {
        for (const end of [-1, 1]) {
          const gableFace = (halfWidth, bottom, top, offset) => {
            const along = end * (hw + offset);
            G.trim.quad(
              P(along, end * halfWidth, bottom),
              P(along, -end * halfWidth, bottom),
              P(along, -end * halfWidth, top),
              P(along, end * halfWidth, top),
            );
          };
          G.trim.color(0xbab4a8);
          gableFace(0.54, H + 0.16, H + 1.38, 0.018);
          G.trim.color(0x435965);
          gableFace(0.45, H + 0.25, H + 1.29, 0.032);
          G.trim.color(0xe2dfd7);
          gableFace(0.026, H + 0.25, H + 1.29, 0.047);
          gableFace(0.45, H + 0.99, H + 1.04, 0.05);
          G.trim.box(
            P,
            Math.min(end * hw, end * (hw + 0.14)),
            Math.max(end * hw, end * (hw + 0.14)),
            -0.59,
            0.59,
            H + 0.12,
            H + 0.19,
          );
        }
      }
      G.plain.color(0xe8e4da);
      G.plain.box(P, -hw - o, hw + o, hd + o - 0.12, hd + o, H - 0.3, H - 0.1);
      G.plain.box(P, -hw - o, hw + o, -hd - o, -hd - o + 0.12, H - 0.3, H - 0.1);
      G.plain.color(0x8a8f94);
      G.plain.box(P, -hw - o, hw + o, hd + o - 0.02, hd + o + 0.1, H - 0.2, H - 0.1);
      G.plain.box(P, hw + 0.05, hw + 0.15, hd + 0.05, hd + 0.15, 0.3, H - 0.15);
      const ca = wr(-hw * 0.6, hw * 0.6);
      G.plain.color(0x8e5445);
      G.plain.box(P, ca - 0.3, ca + 0.3, -hd * 0.45, -hd * 0.45 + 0.6, H + rh * 0.4, H + rh + 0.7);
      const chimneyBack = -hd * 0.45;
      G.plain.color(0x575754);
      G.plain.box(P, ca - 0.38, ca + 0.38, chimneyBack - 0.08, chimneyBack + 0.68, H + rh + 0.7, H + rh + 0.79);
      G.plain.color(0x302e2c);
      G.plain.box(P, ca - 0.17, ca + 0.17, chimneyBack + 0.13, chimneyBack + 0.47, H + rh + 0.79, H + rh + 0.94);
      if (!timber && hw >= 3 && hd >= 2.8 && Math.abs(Math.floor(b.x) + Math.floor(b.z)) % 4 === 0) {
        const slope = (rh + 0.12) / (hd + o);
        const panelPoint = (along, depth, lift) => P(along, -depth, H + rh - depth * slope + lift);
        const panelFace = (left, right, near, far, lift) =>
          G.plain.quad(
            panelPoint(right, far, lift),
            panelPoint(left, far, lift),
            panelPoint(left, near, lift),
            panelPoint(right, near, lift),
          );
        const panelDepth = 1.72 / Math.hypot(1, slope);
        for (let col = 0; col < Math.min(8, Math.floor((b.w - 1) / 1.12)); col++) {
          const left = -hw + 0.5 + col * 1.12;
          if (left < ca + 0.5 && left + 1.08 > ca - 0.5) continue;
          G.plain.color(0x91999b);
          panelFace(left, left + 1.08, 0.55, 0.55 + panelDepth, 0.09);
          G.plain.color(col % 3 === 0 ? 0x263946 : 0x293d49);
          panelFace(left + 0.035, left + 1.045, 0.59, 0.55 + panelDepth - 0.04, 0.1);
        }
      }
      if (!b.urban && R2() < 0.35 && b.w > 9) {
        const xa = rr(-hw + 2, hw - 2);
        const f0 = hd * 0.25;
        const f1 = hd * 0.9;
        const y0 = H + rh * (1 - f1 / (hd + o));
        const y1 = H + rh * (1 - f0 / (hd + o)) + 0.1;
        G.plain.color(wc, shade);
        G.plain.box(P, xa - 1.1, xa + 1.1, f0, f1, y0 - 0.2, y1 - 0.15);
        G.roof.color(rc, 0.95);
        G.roof.quad(
          P(xa - 1.3, f1 + 0.2, y1 - 0.25),
          P(xa + 1.3, f1 + 0.2, y1 - 0.25),
          P(xa + 1.3, f0, y1 + 0.05),
          P(xa - 1.3, f0, y1 + 0.05),
          1,
          0.6,
        );
        G.plain.color(0x34424f);
        G.plain.box(P, xa - 0.6, xa + 0.6, f1, f1 + 0.02, y0, y0 + 1.0);
      } else if (R2() < 0.4) {
        const xa = rr(-hw + 1.5, hw - 1.5);
        const f = hd * 0.5;
        const y = H + rh * (1 - f / (hd + o)) + 0.06;
        const t = (rh / (hd + o)) * 0.55;
        G.plain.color(0x2f3a44);
        G.plain.quad(
          P(xa - 0.4, f + 0.55, y - t),
          P(xa + 0.4, f + 0.55, y - t),
          P(xa + 0.4, f - 0.55, y + t),
          P(xa - 0.4, f - 0.55, y + t),
        );
      }
    }
    if ((b.urban || b.mid) && b.floors >= 2 && R2() < (b.urban ? 0.55 : 0.4)) {
      const bc = pick(balC);
      const cols = [];
      for (let i = 0; i < nu; i++)
        if ((i + (nu > 3 ? 1 : 0)) % 2 === 0 && i !== Math.floor(da == null ? -1 : (da + hw) / (b.w / nu)))
          cols.push(i);
      for (let f = 1; f < b.floors; f++)
        for (const i of cols) {
          const a = (i + 0.5) * (b.w / nu) - hw;
          const w2 = W(a, hd + 0.02);
          put('balcony', w2[0], w2[1], ry, { y: 0.3 + f * 3 - 0.18, c: bc });
          if (R2() < 0.22) {
            const w3 = W(a + rr(0.6, 1.1), hd + 1.25);
            put('satdish', w3[0], w3[1], ry + rr(-0.8, 0.2), { y: 0.3 + f * 3 + 0.5, s: 0.9 });
          }
        }
    } else if (R2() < 0.15) {
      const w3 = W(rr(-hw + 1, hw - 1), hd + 0.02);
      put('satdish', w3[0], w3[1], ry + rr(-0.6, 0.6), { y: 0.3 + 3 * Math.max(1, b.floors - 1) + 0.8 });
    }
    b.da = da;
    if (b.hedge) frontGarden(G, b, P, W, ry, hw, hd, da);
    else if (!b.urban && !b.bay && da != null) {
      const fb = hd + b.front - b.sd - 0.3;
      G.plain.color(0xb3ada2);
      G.plain.quad(P(-hw, fb, 0.03), P(hw, fb, 0.03), P(hw, hd, 0.03), P(-hw, hd, 0.03));
      const ba = da > 0 ? da - 2.2 : da + 2.2;
      for (let k = 0; k < 2 + (R2() < 0.5 ? 1 : 0); k++) {
        const w3 = W(ba + (da > 0 ? -k : k) * 0.68, hd + 0.9);
        put('wheeliebin', w3[0], w3[1], ry + rr(-0.15, 0.15), {
          c: binC[(k * 2 + Math.floor(R2() * 3)) % binC.length],
        });
      }
    }
  }
  function flatRoof(G, P, hw, hd, H, wc, shade) {
    G.plain.color(0x6d7074);
    G.plain.box(P, -hw, hw, -hd, hd, H - 0.1, H + 0.05);
    G.plain.color(wc, shade * 0.96);
    G.plain.box(P, -hw - 0.05, hw + 0.05, hd - 0.25, hd + 0.05, H - 0.1, H + 0.45);
    G.plain.box(P, -hw - 0.05, hw + 0.05, -hd - 0.05, -hd + 0.25, H - 0.1, H + 0.45);
    G.plain.box(P, -hw - 0.05, -hw + 0.25, -hd, hd, H - 0.1, H + 0.45);
    G.plain.box(P, hw - 0.25, hw + 0.05, -hd, hd, H - 0.1, H + 0.45);
    G.plain.color(0x8a8f94);
    G.plain.box(P, -hw - 0.07, hw + 0.07, hd + 0.03, hd + 0.08, H + 0.38, H + 0.47);
    const unit = -hw * 0.42;
    G.plain.color(0x45494a);
    G.plain.box(P, unit - 0.8, unit + 0.8, -0.51, 0.51, H + 0.05, H + 0.19);
    G.plain.color(0xb4b8b3);
    G.plain.box(P, unit - 0.75, unit + 0.75, -0.45, 0.45, H + 0.19, H + 0.97);
    for (let slat = 0; slat < 5; slat++) {
      const height = H + 0.32 + slat * 0.11;
      G.plain.color(0x505858);
      G.plain.box(P, unit - 0.62, unit + 0.62, -0.46, 0.46, height, height + 0.045);
    }
    G.plain.color(0x838a8b);
    G.plain.box(P, unit - 0.81, unit + 0.81, -0.5, 0.5, H + 0.97, H + 1.04);
  }
  function halfTimber(G, b, P, hw, hd, H, nu, shop) {
    const y0 = shop ? 3.3 : 0.3;
    const bw = b.w / nu;
    const f = hd + 0.045;
    const T = 0.16;
    G.plain.color(pick([0x4a3426, 0x3b2a20, 0x5a3b28, 0x2e2621]));
    for (let k = 0; y0 + 3 * k < H - 0.2; k++) {
      const y = y0 + 3 * k;
      G.plain.box(P, -hw, hw, hd, f, y, y + T);
      G.plain.box(P, -hw, hw, hd, f, y + 0.5, y + 0.5 + T * 0.8);
      for (let i = 0; i < nu; i++) {
        const a0 = -hw + i * bw + T / 2 + 0.25;
        const a1 = -hw + (i + 1) * bw - T / 2 - 0.25;
        const ya = y + T;
        const yb = y + 0.5;
        G.plain.quad(P(a0, f, ya), P(a0 + T, f, ya), P(a1, f, yb), P(a1 - T, f, yb));
        G.plain.quad(P(a1, f, ya), P(a1 - T, f, ya), P(a0, f, yb), P(a0 + T, f, yb));
      }
    }
    G.plain.box(P, -hw, hw, hd, f, H - T, H);
    for (let i = 0; i <= nu; i++) {
      const a = -hw + i * bw;
      const corner = i === 0 || i === nu;
      G.plain.box(P, a - T / 2, a + T / 2, corner ? hd - T / 2 : hd, f, y0, H);
    }
  }
  function pavementCrossing(e, d) {
    const at = (s, off) => {
      const q = e.poly.at(s);
      return [q.x - q.dz * d.side * off, q.z + q.dx * d.side * off];
    };
    const half = d.w / 2;
    const P2 = [
      at(d.s - half, e.hw),
      at(d.s + half, e.hw),
      at(d.s + half, e.hw + e.sw + 1),
      at(d.s - half, e.hw + e.sw + 1),
    ];
    occAdd(P2, 'drive', 'drive');
    SCENERY.drives.push({ P: P2 });
  }
  function loweredKerbsClear() {
    for (const e of M.edgeList)
      for (const k of e.lowered || []) {
        if (k.kind === 'drive') continue;
        const at = (s, off) => {
          const q = e.poly.at(s);
          return [q.x - q.dz * k.side * off, q.z + q.dx * k.side * off];
        };
        const P2 = [at(k.s0, e.hw), at(k.s1, e.hw), at(k.s1, e.hw + e.sw), at(k.s0, e.hw + e.sw)];
        occAdd(P2, 'drive', 'ramp');
        SCENERY.drives.push({ P: P2 });
      }
  }
  function frontGarden(G, b, P, W, ry, hw, hd, da) {
    const f0 = hd + b.front - b.sd - 0.35;
    const kind = R2();
    const seg = 2.5;
    const gap0 = (da == null ? hw - 3.2 : da) - 0.8;
    const gap1 = gap0 + 1.6;
    G.plain.color(pick([0x5b8a45, 0x67944c, 0x557f40, 0x6f9a50]), rr(0.92, 1.05));
    G.plain.quad(P(-hw - 1.5, f0, 0.035), P(hw + 1.2, f0, 0.035), P(hw + 1.2, hd, 0.035), P(-hw - 1.5, hd, 0.035));
    G.plain.color(0xb9b3a6);
    G.plain.quad(P(gap0, f0 + 0.35, 0.05), P(gap1, f0 + 0.35, 0.05), P(gap1, hd, 0.05), P(gap0, hd, 0.05));
    const type = kind < 0.34 ? 'hedge' : kind < 0.6 ? 'fence_jaeger' : kind < 0.82 ? 'fence_metal' : 'wall_garden';
    const tint =
      type === 'wall_garden'
        ? pick([0xffffff, 0xf3e6cf, 0xe3e6e8, 0xe8d4c0])
        : type === 'hedge'
          ? pick([0xffffff, 0xe6f2dc, 0xf2f6e2])
          : null;
    const run = (a0, a1) => {
      const L = a1 - a0;
      if (L < 0.6) return;
      const n = Math.max(1, Math.round(L / seg));
      const sc = L / n / seg;
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i + 0.5) * L) / n;
        const w = W(a, type === 'hedge' ? f0 - 0.15 : f0);
        put(type, w[0], w[1], ry, { s: [sc, type === 'hedge' ? rr(0.85, 1.1) : 1, 1], c: tint });
      }
    };
    run(-hw - 1.5, gap0);
    run(gap1, hw + 1.2);
    if (type !== 'hedge' && type !== 'wall_garden') {
      for (const a of [gap0, gap1]) {
        const w = W(a, f0);
        put('bollard', w[0], w[1], ry, { s: [1.6, 1.25, 1.6], c: 0x6b5236 });
      }
    }
    const ba = gap1 + 0.6;
    for (let k = 0; k < 2 + (R2() < 0.5 ? 1 : 0); k++) {
      const w = W(ba + k * 0.68, f0 - 0.9);
      put('wheeliebin', w[0], w[1], ry + rr(-0.1, 0.1), { c: binC[(k * 2 + Math.floor(R2() * 3)) % binC.length] });
    }
    if (R2() < 0.45 * b.lk.trees) {
      const w = W(rr(-hw + 1, gap0 - 1), (hd + f0) / 2);
      gardenTrees.push({ x: w[0], z: w[1], k: rr(0.32, 0.5), sp: pick([0, 1, 2, 3, 6, 7]) });
    }
  }

  const garageC = [0xffffff, 0xf1ece2, 0xe6e8ea, 0xeadfcf];
  const bikeC = [0xd23a2a, 0x2a62c4, 0x222222, 0xe0e0e0, 0x2f7d4a];
  for (const row of rows) {
    if (row.e.kind === 'main') continue;
    for (let i = 0; i < row.list.length; i++) {
      const b = row.list[i];
      const nx = row.list[i + 1];
      const gap = nx ? nx.s0 - b.s1 : 0;
      if (b.real || !nx || gap < 3.9 || R2() < 0.3) continue;
      const a = b.w / 2 + gap / 2;
      const fFront = b.dp / 2 - 0.4;
      const fC = fFront - 3;
      const P = (aa, f, y) => [b.x + b.ax * aa + b.fx * f, y, b.z + b.az * aa + b.fz * f];
      const gx = b.x + b.ax * a + b.fx * fC;
      const gz = b.z + b.az * a + b.fz * fC;
      if (
        inPark(gx, gz, 3) ||
        nearRoad(gx, gz, 1.5) ||
        blds.some(gx, gz, 0, (o) => hyp(o.x - gx, o.z - gz) < o.r * 0.6)
      )
        continue;
      const colour = pick(garageC);
      const bike = R2() < 0.35 ? { da: rr(-0.6, 0.6), ry: rr(-0.2, 0.2), c: pick(bikeC) } : null;
      const fb = b.dp / 2 + b.front - b.sd;
      const drive = addDrive(M, row.e, (b.s1 + nx.s0) / 2, row.side);
      if (!drive) continue;
      pavementCrossing(row.e, drive);
      put('garage', gx, gz, Math.atan2(b.fx, b.fz), { c: colour });
      OBST.push({ x: gx, z: gz, hl: 1.5, hw: 3, c: b.ax, s: b.az });
      shared.plain.color(0xa8a49c);
      shared.plain.quad(
        P(a - 1.45, fb, 0.045),
        P(a + 1.45, fb, 0.045),
        P(a + 1.45, fFront, 0.045),
        P(a - 1.45, fFront, 0.045),
      );
      {
        const fk = fb + b.sd - row.e.hw;
        const D = [P(a - 1.45, fFront, 0), P(a + 1.45, fFront, 0), P(a + 1.45, fk, 0), P(a - 1.45, fk, 0)].map((c) => [
          c[0],
          c[2],
        ]);
        occAdd(D, 'drive', 'drive');
        SCENERY.drives.push({ P: D });
      }
      if (bike) {
        const q = P(a + bike.da, (fb + fFront) / 2, 0);
        put('bicycle', q[0], q[2], Math.atan2(b.fx, b.fz) + Math.PI / 2 + bike.ry, { c: bike.c, drive: true });
      }
    }
  }
  loweredKerbsClear();
  if (SCENERY.drives.length)
    for (const name in PL) {
      if (name === 'garage') continue;
      const out = [];
      const g = geo[name];
      const gb = g && occLowBox(g);
      for (const q of PL[name]) {
        const F = !q.drive && !(q.y > OVERHEAD) && propFoot(name, q);
        const D = F && occFind(F, 0.05, isDrive);
        if (!D) {
          out.push(q);
          continue;
        }
        if (!OCC_EDGE.test(name) || !gb || !(gb.x1 > gb.x0)) continue;
        const sx = Array.isArray(q.s) ? q.s[0] : q.s || 1;
        const c = Math.cos(q.ry);
        const sn = Math.sin(q.ry);
        let u0 = 1e9;
        let u1 = -1e9;
        for (const p of D.P) {
          const u = ((p[0] - q.x) * c - (p[1] - q.z) * sn) / sx;
          u0 = Math.min(u0, u);
          u1 = Math.max(u1, u);
        }
        for (const [a0, a1] of [
          [gb.x0, Math.min(gb.x1, u0 - 0.05 / sx)],
          [Math.max(gb.x0, u1 + 0.05 / sx), gb.x1],
        ]) {
          if ((a1 - a0) * sx < 0.3) continue;
          const k = (a1 - a0) / (gb.x1 - gb.x0);
          const mid = (a0 + a1) / 2 - ((gb.x0 + gb.x1) / 2) * k;
          const n = Object.assign({}, q, {
            x: q.x + c * mid * sx,
            z: q.z - sn * mid * sx,
            s: Array.isArray(q.s) ? [q.s[0] * k, q.s[1], q.s[2]] : [sx * k, q.s || 1, q.s || 1],
          });
          if (!onDrive(name, n)) out.push(n);
        }
      }
      PL[name] = out;
    }

  const onSide = (e, s, sd, o) => {
    const p = e.poly.at(s);
    return { x: p.x - p.dz * sd * o, z: p.z + p.dx * sd * o, ry: Math.atan2(p.dz * sd, -p.dx * sd) };
  };
  const busS = (e) => (e.bus ? [e.bus.s - 16, e.bus.s + 16] : null);
  const kf = (e, s, sd) => kerbFree(e, s, sd);
  for (const e of M.edgeList) {
    if (!e.town || e.lot) continue;
    const s0 = e.trimA + 6;
    const s1 = e.len - e.trimB - 6;
    const bs = busS(e);
    if (e.kind === 'main') {
      for (let s = s0 + 9, k = 0; s < s1 - 4; s += rr(17, 23), k++) {
        if (bs && s > bs[0] - 4 && s < bs[1] + 4) continue;
        if (e.zebra != null && Math.abs(s - e.zebra) < 10) continue;
        for (const sd of [1, -1]) {
          if (R2() < 0.25 || !kf(e, s + sd * 4, sd)) continue;
          const q = onSide(e, s + sd * 4, sd, e.hw + 1.1);
          if ((W3.lamps || []).some((l) => hyp(l.x - q.x, l.z - q.z) < 5)) continue;
          put('treeguard', q.x, q.z, q.ry, { y: 0.131 });
          streetTrees.push({ x: q.x, z: q.z, k: rr(0.75, 0.95), sp: 6 });
        }
      }
      for (let s = s0 + 4; s < s1; s += rr(26, 40)) {
        const sd = R2() < 0.5 ? 1 : -1;
        if (bs && s > bs[0] && s < bs[1]) continue;
        if (!kf(e, s, sd) || !kf(e, s + 2, sd) || !kf(e, s - 1, sd)) continue;
        const what = R2();
        const q = onSide(e, s, sd, e.hw + 0.7);
        if (what < 0.3) put('bin', q.x, q.z, q.ry + Math.PI);
        else if (what < 0.5) {
          const q2 = onSide(e, s, sd, e.hw + e.sw - 0.45);
          put('bikerack', q2.x, q2.z, q2.ry);
          for (let k = 0; k < 3; k++)
            if (R2() < 0.55) {
              const q3 = onSide(e, s - 1 + k, sd, e.hw + e.sw - 0.45);
              put('bicycle', q3.x, q3.z, q3.ry + Math.PI / 2, {
                c: pick([0xd23a2a, 0x2a62c4, 0x222222, 0xe0e0e0, 0x2f7d4a, 0x9a6a3a]),
              });
            }
        } else if (what < 0.62) {
          const q2 = onSide(e, s, sd, e.hw + e.sw - 0.35);
          put('cabinet', q2.x, q2.z, q2.ry);
        } else if (what < 0.7) put('postbox', q.x, q.z, q.ry + Math.PI);
      }
      if (e.zebra != null)
        for (const sd of [1, -1])
          for (const ds of [-3.2, -2.4, 2.4, 3.2]) {
            const q = onSide(e, e.zebra + ds, sd, e.hw + 0.3);
            put('bollard', q.x, q.z, q.ry);
          }
    } else if (e.kind === 'zone') {
      for (let s = s0 + 8, k = 0; s < s1 - 4; s += 35, k++) {
        const sd = k % 2 ? 1 : -1;
        if (!kf(e, s, sd)) continue;
        const q = onSide(e, s, sd, e.hw + 0.85);
        put('lamp_post', q.x, q.z, q.ry);
      }
    } else {
      for (let s = s0 + 10, k = 0; s < s1 - 4; s += 34, k++) {
        const sd = k % 2 ? 1 : -1;
        if (!kf(e, s, sd)) continue;
        const q = onSide(e, s, sd, e.hw + 0.7);
        if (!(e.narrow && s > e.narrow.s0 - 6 && s < e.narrow.s1 + 6)) put('lamp_peitsche', q.x, q.z, q.ry);
      }
    }
  }
  for (const l of W3.lamps || []) put('lamp_led', l.x, l.z, Math.atan2(Math.cos(l.h), Math.sin(l.h)));
  for (const e of M.edgeList)
    if (e.bus) {
      const sd = e.bus.side;
      const o = e.hw + 3.1 + e.sw - 0.8;
      const q = onSide(e, e.bus.s - 1, sd, o);
      put('shelter', q.x, q.z, q.ry);
      put('shelter_glass', q.x, q.z, q.ry);
      put('shelter_lit', q.x, q.z, q.ry);
      const q2 = onSide(e, e.bus.s + 4.2, sd, e.hw + 3.1 + 0.5);
      put('bin', q2.x, q2.z, q2.ry + Math.PI);
      const q3 = onSide(e, e.bus.s - 7.5, sd, e.hw + 3.1 + e.sw - 0.5);
      put('bench', q3.x, q3.z, q3.ry);
    }
  for (const { nid, ang } of [
    { nid: 'M3', ang: 2.4 },
    { nid: 'M1', ang: -0.8 },
    { nid: 'S1', ang: 0.8 },
  ]) {
    const n = M.nodes[nid];
    if (!n) continue;
    const r = (n.rad || 14) + 2.2;
    const x = n.x + Math.cos(ang) * r;
    const z = n.z + Math.sin(ang) * r;
    if (!nearRoad(x, z, 0.4)) {
      put('litfass', x, z, R2() * 6);
      put('litfass_poster', x, z, R2() * 6);
    }
  }
  {
    const n = M.nodes.Z22;
    if (n) {
      const base = { x: n.x + 14, z: n.z + 12 };
      [0xf0f0ea, 0x6b3f22, 0x2f6a3a].forEach((c, i) => {
        const x = base.x + i * 1.5;
        const z = base.z;
        if (!nearRoad(x, z, 0.8)) put('glassbin', x, z, Math.PI, { c });
      });
    }
  }

  const FG = {};
  for (const k of FIELD_KINDS) FG[k] = new GeoB();
  const fw = [
    { kind: 'wheat', weight: 3 },
    { kind: 'rape', weight: 1.2 },
    { kind: 'maize', weight: 1.6 },
    { kind: 'meadow', weight: 2.2 },
    { kind: 'plough', weight: 1.4 },
    { kind: 'stubble', weight: 1 },
  ];
  const field = (x0, x1, z0, z1) => {
    for (let x = x0; x < x1; x += 230)
      for (let z = z0; z < z1; z += 150) {
        const a = x + wr(4, 12);
        const c = Math.min(x1, x + 230) - wr(4, 12);
        const e = z + wr(4, 10);
        const f = Math.min(z1, z + 150) - wr(4, 10);
        wr(0, 1);
        let t = R2() * 9.4;
        let kind = 'wheat';
        for (const q of fw) {
          if ((t -= q.weight) <= 0) {
            kind = q.kind;
            break;
          }
        }
        const gb = FG[kind];
        const along = R2() < 0.5;
        const N = 6;
        const base = rr(0.9, 1.05);
        const ph = R2() * 6;
        for (let i = 0; i < N; i++)
          for (let j = 0; j < N; j++) {
            const xa = a + ((c - a) * i) / N;
            const xb = a + ((c - a) * (i + 1)) / N;
            const za = e + ((f - e) * j) / N;
            const zb = e + ((f - e) * (j + 1)) / N;
            const uv = (px, pz) => (along ? [px / 8, pz / 8] : [pz / 8, px / 8]);
            const P4 = [
              [xa, za],
              [xa, zb],
              [xb, zb],
              [xb, za],
            ];
            const ii = gb.n;
            for (const [px, pz] of P4) {
              const q = uv(px, pz);
              const w =
                Math.sin(px * 0.031 + pz * 0.012 + ph) * 0.06 + Math.sin(pz * 0.043 - px * 0.017 + ph * 2) * 0.05;
              const k = base * (1 + w);
              gb.c.setRGB(k * (1 + w * 0.5), k, k * (1 - w));
              gb.v([px, -0.035, pz], q[0], q[1]);
            }
            gb.idx.push(ii, ii + 1, ii + 2, ii, ii + 2, ii + 3);
          }
      }
  };
  field(-760, 3760, -1100, -722);
  field(-760, 3760, -545, -330);
  field(770, 3760, -330, 520);
  field(-1300, -560, -330, 520);
  field(-560, 770, 470, 760);

  const tex = {
    win: windowTile('plain'),
    winS: windowTile('shutter'),
    brick: windowTile('brick'),
    shop: shopTile(),
    roof: roofTile(),
    sign: shopSigns(),
  };
  const glow = {
    win: ['win', windowGlowTile('plain')],
    winS: ['win', windowGlowTile('shutter')],
    brick: ['win', windowGlowTile('brick')],
    shop: ['shop', shopGlowTile()],
    sign: ['sign', null],
  };
  const batchMats = {};
  const matOf = (k) => {
    if (batchMats[k]) return batchMats[k];
    if (k === 'clad') return (batchMats[k] = L({ map: claddingTile() }));
    const wm = L({ map: tex[k] });
    if (glow[k]) {
      wm.userData.envWin = glow[k][0];
      wm.userData.envWinMap = glow[k][1] || tex[k];
    }
    return (batchMats[k] = wm);
  };
  for (const k of ['win', 'winS', 'brick', 'shop', 'roof', 'sign']) {
    tex[k].colorSpace = THREE.SRGBColorSpace;
    if (shared[k].n) {
      if (glow[k]) shared[k].useSeed = true;
      scene.add(shared[k].mesh(matOf(k)));
    }
  }
  if (shared.clad.n) scene.add(shared.clad.mesh(matOf('clad')));
  const masonry = L();
  const mouldings = L();
  const realMats = {};
  for (const chunk of lod2Chunks.values()) {
    for (const k of ['win', 'winS', 'brick', 'shop', 'roof', 'clad'])
      if (chunk[k].n) {
        if (glow[k]) chunk[k].useSeed = true;
        scene.add(chunk[k].mesh(matOf(k)));
      }
    if (chunk.plain.n) scene.add(chunk.plain.mesh(masonry));
    if (chunk.wire.n) {
      const mesh = chunk.wire.mesh(realMats.wire || (realMats.wire = L({ map: wireTexture(), alphaTest: 0.45 })));
      mesh.castShadow = false;
      scene.add(mesh);
    }
    if (chunk.hedge.n) scene.add(chunk.hedge.mesh(realMats.hedge || (realMats.hedge = L({ map: hedgeTexture() }))));
  }
  for (const block of [shared, ...detailBlocks.values()]) {
    if (block.plain.n) scene.add(block.plain.mesh(masonry));
    if (block.trim.n) {
      const mesh = block.trim.mesh(mouldings);
      mesh.castShadow = false;
      scene.add(mesh);
    }
  }
  for (const k of FIELD_KINDS)
    if (FG[k].n) {
      const t = fieldTexture(k);
      t.colorSpace = THREE.SRGBColorSpace;
      const fm = FG[k].mesh(L({ map: t }));
      fm.castShadow = false;
      scene.add(fm);
    }

  buildClutter(scene, M, rows, PL, put, parkTrees);

  const railZ = M.edges.n2.poly.at(M.edges.n2.rail).z;
  const T = TREES;
  T.list = [];
  const sp2v = (sp) => (sp === 6 ? 6 : sp >= 7 ? 7 + Math.floor(R2() * 2) : sp * 2 + Math.floor(R2() * 2));
  const tree = (x, z, k, sp, force) => {
    if (
      !force &&
      (inPark(x, z, 1) ||
        Math.abs(z - railZ) < 7 ||
        nearRoad(x, z, 2.5) ||
        blds.some(x, z, 2.5, (o) => hyp(o.x - x, o.z - z) < o.r + 2.5) ||
        onCarriageway(x, z))
    )
      return;
    const v = sp2v(sp);
    const conifer = v >= 7;
    T.list.push({
      x,
      z,
      k: k || wr(0.8, 1.35),
      v,
      ry: R2() * TAU,
      hue: (conifer ? 0.3 : 0.23) + rr(-0.03, 0.04),
      sat: rr(0.12, 0.32),
      lum: rr(0.78, 0.98),
    });
  };
  const mix = (w) => {
    let r = R2() * w.reduce((a, b) => a + b[1], 0);
    for (const q of w) {
      if ((r -= q[1]) <= 0) return q[0];
    }
    return w[0][0];
  };
  const roadside = [
    [0, 4],
    [2, 2],
    [1, 2],
    [7, 1],
  ];
  const forest = [
    [7, 6],
    [1, 2],
    [0, 1.5],
    [2, 0.8],
  ];
  const town = [
    [0, 3],
    [1, 3],
    [2, 2],
    [7, 1.5],
    [6, 1],
  ];
  for (const e of M.edgeList)
    if (!e.town && !e.oneway) {
      if (e.id === 'l2') {
        for (let s = e.trimA + 30; s < e.len - e.trimB - 30; s += rr(13, 16))
          for (const sd of [1, -1]) {
            const p = e.poly.at(s);
            const o = e.hw + rr(3.4, 4.0);
            tree(p.x - p.dz * sd * o, p.z + p.dx * sd * o, rr(0.9, 1.1), 0);
          }
        continue;
      }
      for (let s = e.trimA + 10; s < e.len - e.trimB - 10; s += wr(16, 34)) {
        const p = e.poly.at(s);
        const sd = W3.wrng() < 0.5 ? 1 : -1;
        const o = e.hw + wr(4.5, 9);
        tree(p.x - p.dz * sd * o, p.z + p.dx * sd * o, undefined, mix(roadside));
      }
    }
  for (let i = 0; i < 520; i++) tree(wr(-650, 3600), wr(-672, -584), undefined, mix(forest));
  for (let i = 0; i < 420; i++) tree(wr(-650, 3600), wr(-790, -718), undefined, mix(forest));
  for (let i = 0; i < 160; i++) tree(wr(-560, 3100), wr(-548, -535), undefined, mix(roadside));
  for (let i = 0; i < 220; i++) tree(wr(-520, 760), wr(-330, 440), wr(0.55, 0.95), mix(town));
  for (let i = 0; i < 700; i++) tree(rr(-650, 3600), rr(-672, -592), rr(0.75, 1.3), mix(forest));
  for (let i = 0; i < 500; i++) tree(rr(-650, 3600), rr(-790, -722), rr(0.75, 1.3), mix(forest));
  if (W3.islandTree)
    T.list.push({ x: W3.islandTree.x, z: W3.islandTree.z, k: 0.8, v: 0, ry: 1, hue: 0.25, sat: 0.25, lum: 0.92 });
  for (const t of parkTrees)
    T.list.push({
      x: t.x,
      z: t.z,
      k: t.k,
      v: sp2v(t.sp),
      ry: R2() * TAU,
      hue: 0.24 + rr(-0.03, 0.03),
      sat: 0.25,
      lum: rr(0.82, 0.96),
    });
  for (const t of streetTrees)
    T.list.push({ x: t.x, z: t.z, k: t.k, v: 6, ry: R2() * TAU, hue: 0.24, sat: 0.25, lum: 0.9 });
  const treeOnDrive = (x, z, k) =>
    SCENERY.drives.length && occFind(occRect(x, z, 0, -0.3 * k, 0.3 * k, -0.3 * k, 0.3 * k), 0.3, isDrive);
  for (const t of gardenTrees)
    if (!nearRoad(t.x, t.z, 0.5)) {
      const o = {
        x: t.x,
        z: t.z,
        k: t.k,
        v: sp2v(t.sp),
        ry: R2() * TAU,
        hue: 0.24 + rr(-0.03, 0.03),
        sat: 0.25,
        lum: rr(0.8, 0.95),
      };
      if (!treeOnDrive(t.x, t.z, t.k)) T.list.push(o);
    }
  if (!treesBuild(scene, geo)) fallbackTrees(scene, T.list);

  for (const e of M.edgeList) {
    const zone = (sa, sb, sd, o0, o1) => {
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const p = e.poly.at(sa + ((sb - sa) * k) / 4);
        pts.push([p.x - p.dz * sd * o0, p.z + p.dx * sd * o0]);
      }
      for (let k = 4; k >= 0; k--) {
        const p = e.poly.at(sa + ((sb - sa) * k) / 4);
        pts.push([p.x - p.dz * sd * o1, p.z + p.dx * sd * o1]);
      }
      for (let k = 0; k < 4; k++) occAdd([pts[k], pts[k + 1], pts[8 - k], pts[9 - k]], 'zone', 'zone');
    };
    if (e.bus) zone(e.bus.s - 15, e.bus.s + 15, e.bus.side, e.hw - 0.5, e.hw + 3);
    if (e.bay) zone(e.bay.s0, e.bay.s1, e.bay.side, e.hw - 0.5, e.hw + 2.6);
    if (e.zebra != null) for (const sd of [1, -1]) zone(e.zebra - 5, e.zebra + 5, sd, e.hw - 0.5, e.hw + (e.sw || 0.5));
  }

  const mats = propMaterials();
  SCENERY.lamps = [];
  for (const { name, hy, hd, kind } of [
    { name: 'lamp_led', hy: 8.05, hd: 1.57, kind: 0 },
    { name: 'lamp_peitsche', hy: 8.5, hd: 2.75, kind: 1 },
    { name: 'lamp_post', hy: 4.7, hd: 0, kind: 2 },
  ])
    for (const q of PL[name] || [])
      SCENERY.lamps.push({ x: q.x + Math.sin(q.ry) * hd, y: hy, z: q.z + Math.cos(q.ry) * hd, kind });
  for (const name in PL) {
    const g = geo[name];
    const list = PL[name];
    if (!g || !list.length) continue;
    for (const block of propBlocks(list, g.index.count / 3)) {
      const im = new THREE.InstancedMesh(g, mats[name] || mats.base, block.length);
      block.forEach((q, i) => {
        d.position.set(q.x, q.y || 0, q.z);
        d.rotation.set(0, q.ry || 0, 0);
        if (Array.isArray(q.s)) d.scale.set(q.s[0], q.s[1], q.s[2]);
        else d.scale.setScalar(q.s || 1);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        im.setColorAt(i, col.setHex(q.c == null ? 0xffffff : q.c));
      });
      im.computeBoundingSphere();
      im.castShadow = !/glass|lit|poster|satdish/.test(name);
      im.receiveShadow = true;
      im.name = 'prop_' + name;
      if (/^(bikerack|satdish|postbox|cabinet|treeguard|fence_metal)$/.test(name)) im.layers.set(1);
      scene.add(im);
    }
  }

  const posts = [];
  for (const e of M.edgeList)
    if (e.kind === 'land')
      for (let s = e.trimA + 12; s < e.len - e.trimB - 8; s += 50)
        for (const sd of [1, -1]) {
          const p = e.poly.at(s);
          const o = e.hw + 0.7;
          posts.push({
            x: p.x - p.dz * sd * o,
            z: p.z + p.dx * sd * o,
            h: Math.atan2(p.dz, p.dx) + (sd < 0 ? Math.PI : 0),
          });
        }
  const markers = delineatorMesh(posts.length);
  posts.forEach((q, i) => {
    d.rotation.set(0, -q.h, 0);
    d.scale.set(1, 1, 1);
    d.position.set(q.x, 0, q.z);
    d.updateMatrix();
    markers.setMatrixAt(i, d.matrix);
  });
  markers.computeBoundingSphere();
  scene.add(markers);

  buildDecals(scene, M, rows);
  scene.traverse((o) => {
    for (const m of [].concat(o.material || []))
      if (m.isMeshLambertMaterial && m.map && m.map.macro && !m.userData.macro) {
        const k = (m.userData.macro = m.map.macro);
        m.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <map_fragment>',
            '#include <map_fragment>\n{ vec2 mq = vMapUv * 1.7; float mm = sin(mq.x + 1.7 * sin(mq.y * 0.63)) * sin(mq.y * 1.13 + 1.3 * sin(mq.x * 0.41)) + 0.5 * sin(mq.x * 3.1 + mq.y * 2.3); diffuseColor.rgb *= 1.0 + ' +
              k.toFixed(3) +
              ' * mm; }',
          );
        };
        m.customProgramCacheKey = () => 'macro' + k;
      }
  });
}
export const DECAL = {
  manhole: [0, 0, 256, 256],
  gully: [256, 0, 256, 256],
  patch: [512, 0, 512, 256],
  seam: [0, 256, 1024, 64],
  seam2: [0, 320, 1024, 64],
  blob: [0, 384, 256, 256],
  oil: [256, 384, 256, 256],
  ao: [512, 384, 256, 256],
  grime: [768, 384, 256, 256],
  cobble: [0, 640, 512, 256],
  treeGrate: [0, 896, 128, 128],
  tag0: [512, 640, 256, 192],
  tag1: [768, 640, 256, 192],
  tag2: [512, 832, 256, 192],
  tag3: [768, 832, 256, 192],
};
function decalAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const r = mulberry32(515);
  const rr = (a, b) => a + (b - a) * r();
  {
    g.save();
    g.translate(128, 128);
    g.fillStyle = 'rgba(30,30,32,0.55)';
    g.beginPath();
    g.arc(0, 0, 124, 0, TAU);
    g.fill();
    g.fillStyle = '#5d5f62';
    g.beginPath();
    g.arc(0, 0, 116, 0, TAU);
    g.fill();
    g.fillStyle = '#2c2d2f';
    g.beginPath();
    g.arc(0, 0, 97, 0, TAU);
    g.fill();
    g.fillStyle = '#55575a';
    g.beginPath();
    g.arc(0, 0, 92, 0, TAU);
    g.fill();
    g.strokeStyle = '#36373a';
    g.lineWidth = 7;
    for (let i = -4; i <= 4; i++) {
      const x = i * 20;
      const h = Math.sqrt(Math.max(0, 86 * 86 - x * x));
      g.beginPath();
      g.moveTo(x, -h);
      g.lineTo(x, h);
      g.stroke();
      g.beginPath();
      g.moveTo(-h, x);
      g.lineTo(h, x);
      g.stroke();
    }
    g.fillStyle = '#4c4e51';
    g.beginPath();
    g.arc(0, 0, 30, 0, TAU);
    g.fill();
    g.strokeStyle = '#2e2f31';
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = '#17181a';
    g.beginPath();
    g.arc(-62, 0, 7, 0, TAU);
    g.arc(62, 0, 7, 0, TAU);
    g.fill();
    for (let i = 0; i < 500; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(160,150,130,0.10)';
      const a = r() * TAU;
      const q = Math.sqrt(r()) * 114;
      g.fillRect(Math.cos(a) * q, Math.sin(a) * q, 3, 3);
    }
    g.restore();
  }
  {
    g.save();
    g.translate(256, 0);
    g.fillStyle = 'rgba(28,28,30,0.5)';
    g.fillRect(4, 4, 248, 248);
    g.fillStyle = '#56585b';
    g.fillRect(12, 12, 232, 232);
    g.fillStyle = '#3a3b3e';
    g.fillRect(26, 26, 204, 204);
    for (let i = 0; i < 7; i++) {
      g.fillStyle = '#0d0d0e';
      g.fillRect(36, 36 + i * 27, 184, 13);
      g.fillStyle = 'rgba(120,110,90,0.25)';
      g.fillRect(36 + r() * 120, 38 + i * 27, 20 + r() * 40, 5);
    }
    g.fillStyle = '#3a3b3e';
    g.fillRect(122, 30, 12, 196);
    g.restore();
  }
  {
    g.save();
    g.translate(512, 0);
    g.fillStyle = 'rgba(52,53,57,0.62)';
    g.fillRect(14, 14, 484, 228);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(190,190,190,0.08)';
      g.fillRect(16 + r() * 478, 16 + r() * 222, 3, 3);
    }
    g.strokeStyle = 'rgba(20,20,22,0.62)';
    g.lineWidth = 4.5;
    g.lineJoin = 'round';
    g.beginPath();
    const P = [];
    for (let x = 14; x <= 498; x += 22) P.push([x, 14 + rr(-3, 3)]);
    for (let y = 36; y <= 242; y += 22) P.push([498 + rr(-3, 3), y]);
    for (let x = 476; x >= 14; x -= 22) P.push([x, 242 + rr(-3, 3)]);
    for (let y = 220; y >= 36; y -= 22) P.push([14 + rr(-3, 3), y]);
    P.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
    g.closePath();
    g.stroke();
    g.restore();
  }
  for (let k = 0; k < 2; k++) {
    const y0 = 256 + k * 64 + 32;
    g.strokeStyle = 'rgba(18,18,20,0.7)';
    g.lineCap = 'round';
    for (let x = 0; x < 1024; x += 8) {
      g.lineWidth = 9 + Math.sin(x * 0.02 + k) * 3 + r() * 3;
      g.beginPath();
      g.moveTo(x, y0 + Math.sin(x * 0.012 + k * 2) * 9 + Math.sin(x * 0.05) * 3);
      g.lineTo(x + 8, y0 + Math.sin((x + 8) * 0.012 + k * 2) * 9 + Math.sin((x + 8) * 0.05) * 3);
      g.stroke();
    }
    if (k) {
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(300, y0 + 2);
      g.lineTo(420, y0 - 22);
      g.lineTo(520, y0 - 26);
      g.stroke();
      g.beginPath();
      g.moveTo(700, y0);
      g.lineTo(790, y0 + 22);
      g.stroke();
    }
  }
  {
    const gr = g.createRadialGradient(128, 512, 10, 128, 512, 126);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.55, 'rgba(0,0,0,0.85)');
    gr.addColorStop(0.85, 'rgba(0,0,0,0.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 384, 256, 256);
  }
  for (let i = 0; i < 9; i++) {
    const x = 384 + rr(-50, 50);
    const y = 512 + rr(-50, 50);
    const q = rr(25, 60);
    const gr = g.createRadialGradient(x, y, 0, x, y, q);
    gr.addColorStop(0, 'rgba(18,17,20,0.55)');
    gr.addColorStop(1, 'rgba(18,17,20,0)');
    g.fillStyle = gr;
    g.fillRect(x - q, y - q, 2 * q, 2 * q);
  }
  {
    const gr = g.createLinearGradient(0, 640, 0, 384);
    gr.addColorStop(0, 'rgba(25,23,21,0.56)');
    gr.addColorStop(0.22, 'rgba(25,23,21,0.31)');
    gr.addColorStop(0.62, 'rgba(25,23,21,0.07)');
    gr.addColorStop(1, 'rgba(10,12,18,0)');
    g.fillStyle = gr;
    g.fillRect(512, 384, 256, 256);
  }
  {
    const gr = g.createLinearGradient(0, 640, 0, 384);
    gr.addColorStop(0, 'rgba(70,62,50,0.34)');
    gr.addColorStop(0.3, 'rgba(70,62,50,0.14)');
    gr.addColorStop(1, 'rgba(70,62,50,0)');
    g.fillStyle = gr;
    g.fillRect(768, 384, 256, 256);
    for (let i = 0; i < 26; i++) {
      const x = 768 + r() * 256;
      const w = 14 + r() * 40;
      const h = 40 + r() * 150;
      const g2 = g.createLinearGradient(0, 640, 0, 640 - h);
      g2.addColorStop(0, 'rgba(60,54,44,0.09)');
      g2.addColorStop(1, 'rgba(60,54,44,0)');
      g.fillStyle = g2;
      g.fillRect(x, 640 - h, w, h);
      if (x + w > 1024) g.fillRect(x - 256, 640 - h, w, h);
    }
  }
  {
    g.save();
    g.beginPath();
    g.rect(0, 640, 512, 256);
    g.clip();
    g.fillStyle = '#6f6c68';
    g.fillRect(0, 640, 512, 256);
    for (let y = 0; y < 256; y += 8) {
      const edge = y < 16 || y >= 240;
      for (let x = -((y / 8) % 2) * 8; x < 512; x += edge ? 32 : 16) {
        const v = edge ? rr(186, 208) : rr(150, 196);
        const red = !edge && r() < 0.42;
        g.fillStyle = red
          ? 'rgb(' + Math.round(v * 0.98) + ',' + Math.round(v * 0.74) + ',' + Math.round(v * 0.66) + ')'
          : 'rgb(' + Math.round(v) + ',' + Math.round(v * 0.99) + ',' + Math.round(v * 0.96) + ')';
        g.fillRect(x + 1, 640 + y + 1, (edge ? 32 : 16) - 1.6, 6.6);
      }
    }
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(r() * 512, 640 + r() * 256, 3, 2);
    }
    g.restore();
  }
  g.save();
  g.translate(64, 960);
  g.fillStyle = '#625f56';
  g.fillRect(-61, -61, 122, 122);
  g.fillStyle = '#413c31';
  g.fillRect(-57, -57, 114, 114);
  for (let z = -54; z <= 54; z += 6) {
    for (let x = -54; x <= 54; x += 6) {
      if (x * x + z * z < 19 * 19) continue;
      g.fillStyle = '#282925';
      g.fillRect(x, z, 4, 4);
      g.fillStyle = '#696961';
      g.fillRect(x, z + 4, 4, 1);
    }
  }
  g.strokeStyle = '#262722';
  g.lineWidth = 2;
  g.strokeRect(-57, -57, 114, 114);
  g.beginPath();
  g.arc(0, 0, 20, 0, TAU);
  g.stroke();
  g.restore();
  const tagC = ['#1a1a1c', '#2a4fb0', '#b02a3a', '#1c7a55'];
  for (let k = 0; k < 4; k++) {
    const ox = 512 + (k % 2) * 256;
    const oy = 640 + Math.floor(k / 2) * 192;
    g.save();
    g.beginPath();
    g.rect(ox + 4, oy + 4, 248, 184);
    g.clip();
    g.strokeStyle = tagC[k];
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.globalAlpha = 0.85;
    for (let w = 0; w < 2 + (k % 2); w++) {
      g.lineWidth = k === 1 ? 13 : 8 - w * 2;
      g.beginPath();
      let x = ox + 24 + r() * 20;
      let y = oy + 60 + w * 46 + r() * 20;
      g.moveTo(x, y);
      for (let i = 0; i < 9; i++) {
        const nx = x + rr(14, 30);
        const ny = oy + 40 + w * 46 + rr(0, 56);
        g.bezierCurveTo(x + rr(-12, 24), y - rr(20, 60), nx - rr(-10, 26), ny + rr(10, 40), nx, ny);
        x = nx;
        y = ny;
        if (x > ox + 226) break;
      }
      g.stroke();
    }
    if (k === 1) {
      g.globalAlpha = 0.5;
      g.strokeStyle = '#e8e8f0';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(ox + 30, oy + 150);
      g.quadraticCurveTo(ox + 128, oy + 120, ox + 226, oy + 156);
      g.stroke();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function buildDecals(scene, M, rows) {
  const r = mulberry32(991);
  const rr = (a, b) => a + (b - a) * r();
  const gd = new GeoB();
  const wl = new GeoB();
  const Y = 0.012;
  const uv = (cell, fu0, fu1) => {
    const e = 1.5 / 1024;
    const u0 = cell[0] / 1024 + e;
    const u1 = (cell[0] + cell[2]) / 1024 - e;
    return [
      u0 + (u1 - u0) * (fu0 || 0),
      1 - (cell[1] + cell[3]) / 1024 + e,
      u0 + (u1 - u0) * (fu1 == null ? 1 : fu1),
      1 - cell[1] / 1024 - e,
    ];
  };
  const flat = (cell, x, z, dx, dz, hl, hw, y, tint, a) => {
    const q = uv(cell);
    const px = dz;
    const pz = -dx;
    gd.color(0xffffff, tint == null ? 1 : tint);
    if (a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = dx * c - dz * s;
      dz = dx * s + dz * c;
      dx = nx;
    }
    gd.quadUV(
      [x - dx * hl - (a ? dz : px) * hw, y, z - dz * hl - (a ? -dx : pz) * hw],
      [x + dx * hl - (a ? dz : px) * hw, y, z + dz * hl - (a ? -dx : pz) * hw],
      [x + dx * hl + (a ? dz : px) * hw, y, z + dz * hl + (a ? -dx : pz) * hw],
      [x - dx * hl + (a ? dz : px) * hw, y, z - dz * hl + (a ? -dx : pz) * hw],
      q[0],
      q[1],
      q[2],
      q[3],
    );
  };
  for (const q of SCENERY.PL.treeguard || []) {
    flat(DECAL.treeGrate, q.x, q.z, Math.cos(q.ry), -Math.sin(q.ry), 0.82, 0.82, q.y + 0.012, 1);
  }
  const strip = (cell, poly, s0, s1, off, hw, y, tint, across) => {
    const n = Math.max(1, Math.ceil((s1 - s0) / 3));
    gd.color(0xffffff, tint == null ? 1 : tint);
    for (let i = 0; i < n; i++) {
      const a = poly.at(s0 + ((s1 - s0) * i) / n);
      const b = poly.at(s0 + ((s1 - s0) * (i + 1)) / n);
      const q = uv(cell, across ? 0 : i / n, across ? 1 : (i + 1) / n);
      const v0 = across ? q[1] + ((q[3] - q[1]) * i) / n : q[1];
      const v1 = across ? q[1] + ((q[3] - q[1]) * (i + 1)) / n : q[3];
      const A0 = [a.x - a.dz * (off - hw), y, a.z + a.dx * (off - hw)];
      const A1 = [a.x - a.dz * (off + hw), y, a.z + a.dx * (off + hw)];
      const B0 = [b.x - b.dz * (off - hw), y, b.z + b.dx * (off - hw)];
      const B1 = [b.x - b.dz * (off + hw), y, b.z + b.dx * (off + hw)];
      if (across) {
        const j = gd.v(A0, q[0], v0);
        gd.v(A1, q[2], v0);
        gd.v(B1, q[2], v1);
        gd.v(B0, q[0], v1);
        gd.idx.push(j, j + 2, j + 1, j, j + 3, j + 2);
      } else {
        const j = gd.v(A0, q[0], q[1]);
        gd.v(B0, q[2], q[1]);
        gd.v(B1, q[2], q[3]);
        gd.v(A1, q[0], q[3]);
        gd.idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
      }
    }
  };
  for (const e of M.edgeList) {
    if (e.oneway || e.kind === 'ramp' || !e.core) continue;
    const core = e.core;
    const L = core.len;
    const hw = e.hw;
    const town = !!e.town;
    const lw = e.lw || hw / 2;
    const inBay = (s, sd) =>
      (e.bay && e.bay.side === sd && s > e.bay.s0 - e.trimA - 2 && s < e.bay.s1 - e.trimA + 2) ||
      (e.bus && e.bus.side === sd && Math.abs(s - (e.bus.s - e.trimA)) < 13);
    if (L < 16) continue;
    if (e.zone && L > 30) {
      strip(DECAL.cobble, core, 1.4, 5.4, 0, hw - 0.01, Y, 1, true);
      strip(DECAL.cobble, core, L - 5.4, L - 1.4, 0, hw - 0.01, Y, 1, true);
    }
    const sA = e.zone ? 8 : 5;
    const sB = L - sA;
    for (let s = sA + rr(0, 30); s < sB; s += town ? rr(30, 70) : rr(70, 160)) {
      const p = core.at(s);
      const hl = rr(0.8, 2.8);
      const w2 = rr(0.5, 1.3);
      const o = rr(-hw + w2 + 0.5, hw - w2 - 0.5);
      flat(DECAL.patch, p.x - p.dz * o, p.z + p.dx * o, p.dx, p.dz, hl, w2, Y, rr(0.8, 1.5));
    }
    for (let s = sA + rr(0, 20); s < sB - 6; s += town ? rr(18, 45) : rr(35, 90)) {
      const len = Math.min(rr(4, 15), sB - s);
      const o = r() < 0.4 ? rr(-0.15, 0.15) : (r() < 0.5 ? 1 : -1) * rr(0.6, hw - 0.6);
      strip(r() < 0.6 ? DECAL.seam : DECAL.seam2, core, s, s + len, o, 0.17, Y + 0.002, 1);
    }
    for (let s = sA + rr(0, 30); s < sB; s += rr(28, 75)) {
      const p = core.at(s);
      const o = (r() < 0.5 ? 1 : -1) * (lw * 0.5 + rr(-0.25, 0.25));
      const q = rr(0.45, 1.1);
      flat(DECAL.oil, p.x - p.dz * o, p.z + p.dx * o, p.dx, p.dz, q * rr(1, 1.8), q, Y + 0.003, 1, r() * TAU);
    }
    if (!town) continue;
    for (let s = sA + rr(2, 20); s < sB; s += rr(24, 52)) {
      const p = core.at(s);
      const o = (r() < 0.5 ? 1 : -1) * (lw * 0.5 + rr(-0.5, 0.5));
      flat(DECAL.manhole, p.x - p.dz * o, p.z + p.dx * o, p.dx, p.dz, 0.36, 0.36, Y + 0.004, 1, r() * TAU);
    }
    if (e.sw)
      for (let s = sA + 3, k = 0; s < sB; s += 26, k++) {
        const sd = k % 2 ? 1 : -1;
        if (inBay(s, sd)) continue;
        const p = core.at(s);
        const o = sd * (hw - 0.27);
        flat(DECAL.gully, p.x - p.dz * o, p.z + p.dx * o, p.dx, p.dz, 0.25, 0.2, Y + 0.004, 1);
      }
  }
  let walkM = null;
  scene.traverse((o) => {
    if (!walkM && o.material && o.material.map && o.material.map.macro === 0.1) walkM = o.material;
  });
  const fore = walkM ? new Batch() : null;
  for (const row of rows)
    for (const b of row.list) {
      if (b.real) continue;
      const hw = b.w / 2;
      const hd = b.dp / 2;
      const P = (a, f, y) => [b.x + b.ax * a + b.fx * f, y, b.z + b.az * a + b.fz * f];
      const yF = b.urban ? 0.152 : 0.058;
      const qa = uv(DECAL.ao);
      const W = 0.65 + 0.12 * b.floors;
      const ground = (a0, f0, a1, f1, oa, of, y) => {
        gd.color(0xffffff);
        gd.quadUV(
          P(a0, f0, y),
          P(a1, f1, y),
          P(a1 + oa * W, f1 + of * W, y),
          P(a0 + oa * W, f0 + of * W, y),
          qa[0],
          qa[1],
          qa[2],
          qa[3],
        );
      };
      ground(-hw, hd, hw, hd, 0, 1, yF);
      ground(hw, -hd, -hw, -hd, 0, -1, 0.058);
      ground(hw, hd, hw, -hd, 1, 0, 0.058);
      ground(-hw, -hd, -hw, hd, -1, 0, 0.058);
      if (b.urban && fore) {
        const f1 = hd + b.front - b.sd + 0.05;
        const A = P(-hw - 0.9, hd, 0.127);
        const B = P(hw + 0.9, hd, 0.127);
        const C = P(hw + 0.9, f1, 0.127);
        const D = P(-hw - 0.9, f1, 0.127);
        fore.quad(
          fore.v(A[0], A[1], A[2]),
          fore.v(B[0], B[1], B[2]),
          fore.v(C[0], C[1], C[2]),
          fore.v(D[0], D[1], D[2]),
        );
      }
      const dirt = (a0, f0, a1, f1, oa, of, len, h) => {
        const n = Math.max(1, Math.round(len / 4));
        const q = uv(DECAL.grime);
        wl.color(0xffffff);
        for (let i = 0; i < n; i++) {
          const t0 = i / n;
          const t1 = (i + 1) / n;
          const A = P(a0 + (a1 - a0) * t0 + oa * 0.012, f0 + (f1 - f0) * t0 + of * 0.012, 0.32);
          const B = P(a0 + (a1 - a0) * t1 + oa * 0.012, f0 + (f1 - f0) * t1 + of * 0.012, 0.32);
          wl.quadUV(A, B, [B[0], 0.32 + h, B[2]], [A[0], 0.32 + h, A[2]], q[0], q[1], q[2], q[3]);
        }
      };
      if (!b.shop) dirt(-hw, hd, hw, hd, 0, 1, b.w, 1.5);
      dirt(hw, hd, hw, -hd, 1, 0, b.dp, 1.7);
      dirt(-hw, -hd, -hw, hd, -1, 0, b.dp, 1.7);
      if (!b.zone && r() < 0.3) {
        const sd = r() < 0.5 ? 1 : -1;
        const w = rr(1.6, 2.6);
        const f1 = hd - rr(0.3, 1.5);
        const q = uv(DECAL['tag' + Math.floor(r() * 4)]);
        const y0 = rr(0.5, 0.9);
        const a = sd * (hw + 0.02);
        wl.color(0xffffff);
        const A = P(a, sd > 0 ? f1 : f1 - w, y0);
        const B = P(a, sd > 0 ? f1 - w : f1, y0);
        wl.quadUV(A, B, [B[0], y0 + w * 0.75, B[2]], [A[0], y0 + w * 0.75, A[2]], q[0], q[1], q[2], q[3]);
      }
    }
  const tex = decalAtlas();
  const mk = (wet) => {
    const m = new THREE.MeshLambertMaterial({
      map: tex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    m.userData.envWet = wet;
    return m;
  };
  for (const { b, wet, nm } of [
    { b: gd, wet: 1, nm: 'decal_ground' },
    { b: wl, wet: 0.1, nm: 'decal_wall' },
  ]) {
    if (!b.n) continue;
    const m = b.mesh(mk(wet));
    m.castShadow = false;
    m.renderOrder = -1;
    m.name = nm;
    m.layers.set(1);
    scene.add(m);
  }
  SCENERY.decalTex = tex;
  {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const q = uv(DECAL.blob);
    const u = g.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, q[0] + (q[2] - q[0]) * u.getX(i), q[1] + (q[3] - q[1]) * u.getY(i));
    const bm = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0x000000,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const B = (SCENERY.blob = new THREE.InstancedMesh(g, bm, 90));
    B.userData.cap = 90;
    B.count = 0;
    B.frustumCulled = false;
    B.renderOrder = -1;
    B.name = 'blob';
    B.userData.envSkip = true;
    scene.add(B);
  }
  if (fore && fore.n) {
    const m = fore.mesh(walkM, true);
    m.receiveShadow = true;
    m.name = 'forecourt';
    scene.add(m);
  }
}
const STREET_NAMES = [
  'Lindenallee',
  'Schulstraße',
  'Bahnhofstraße',
  'Gartenweg',
  'Mühlenweg',
  'Kirchgasse',
  'Am Anger',
  'Rosenweg',
  'Birkenweg',
  'Marktstraße',
  'Ringstraße',
  'Bergstraße',
  'Wiesenweg',
  'Uferstraße',
  'Brunnenweg',
];
const CLUT = {
  name: (i) => [(i % 4) * 256, Math.floor(i / 4) * 48, 256, 48],
  num: (i) => [(i % 16) * 64, 192 + Math.floor(i / 16) * 48, 64, 48],
  way: (i) => [(i % 4) * 256, 288 + Math.floor(i / 4) * 64, 256, 64],
  poster: (i) => [i * 170, 416, 168, 236],
  board: (i) => [i * 128, 656, 128, 180],
  pschein: [768, 656, 128, 180],
  plan: [896, 656, 128, 180],
  sticker: [0, 840, 256, 180],
  awning: [256, 840, 256, 64],
  goods: (i) => [512 + i * 64, 840, 64, 64],
};
function clutterAtlas(names) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const r = mulberry32(88);
  const rr = (a, b) => a + (b - a) * r();
  const txt = (s, x, y, f, col, al) => {
    g.font = f;
    g.fillStyle = col;
    g.textAlign = al || 'center';
    g.textBaseline = 'middle';
    g.fillText(s, x, y);
  };
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1024, 1024);
  names.slice(0, 16).forEach((n, i) => {
    const q = CLUT.name(i);
    g.fillStyle = '#16181a';
    g.fillRect(q[0], q[1], 256, 48);
    g.fillStyle = '#f7f7f4';
    g.fillRect(q[0] + 4, q[1] + 4, 248, 40);
    let f = 30;
    g.font = 'bold ' + f + 'px Arial';
    while (g.measureText(n).width > 232 && f > 14) {
      f -= 2;
      g.font = 'bold ' + f + 'px Arial';
    }
    txt(n, q[0] + 128, q[1] + 25, 'bold ' + f + 'px Arial', '#16181a');
  });
  for (let i = 0; i < 32; i++) {
    const q = CLUT.num(i);
    g.fillStyle = '#f2f2f0';
    g.fillRect(q[0], q[1], 64, 48);
    g.fillStyle = '#1d4a9a';
    g.fillRect(q[0] + 3, q[1] + 3, 58, 42);
    txt(String(i + 1), q[0] + 32, q[1] + 25, 'bold 30px Arial', '#ffffff');
  }
  const ways = [
    ['Zentrum', '1,2'],
    ['Bahnhof', '0,8'],
    ['Stadtpark', '0,5'],
    ['Freibad', '2,4'],
    ['Rathaus', '300 m'],
    ['Museum', '450 m'],
    ['Markt', '200 m'],
    ['Bücherei', '350 m'],
  ];
  ways.forEach((w, i) => {
    const q = CLUT.way(i);
    const col = i < 4 ? '#1f7a3a' : '#1b1b1b';
    g.fillStyle = col;
    g.fillRect(q[0], q[1], 256, 64);
    g.fillStyle = '#fbfbf8';
    g.fillRect(q[0] + 4, q[1] + 4, 248, 56);
    txt(w[0], q[0] + 62, q[1] + 26, 'bold 26px Arial', col, 'left');
    txt(w[1] + (i < 4 ? ' km' : ''), q[0] + 62, q[1] + 49, '15px Arial', col, 'left');
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(q[0] + 12, q[1] + 32);
    g.lineTo(q[0] + 34, q[1] + 14);
    g.lineTo(q[0] + 34, q[1] + 25);
    g.lineTo(q[0] + 52, q[1] + 25);
    g.lineTo(q[0] + 52, q[1] + 39);
    g.lineTo(q[0] + 34, q[1] + 39);
    g.lineTo(q[0] + 34, q[1] + 50);
    g.fill();
    if (i < 4) {
      g.strokeStyle = col;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(q[0] + 214, q[1] + 40, 9, 0, TAU);
      g.moveTo(q[0] + 245, q[1] + 40);
      g.arc(q[0] + 236, q[1] + 40, 9, 0, TAU);
      g.moveTo(q[0] + 214, q[1] + 40);
      g.lineTo(q[0] + 222, q[1] + 24);
      g.lineTo(q[0] + 232, q[1] + 24);
      g.lineTo(q[0] + 236, q[1] + 40);
      g.moveTo(q[0] + 222, q[1] + 24);
      g.lineTo(q[0] + 227, q[1] + 40);
      g.lineTo(q[0] + 214, q[1] + 40);
      g.stroke();
    }
  });
  const posters = [
    ['#1f6fb5', '#ffffff', 'STADTFEST', 'Lindental feiert', '14.–16. Juni'],
    ['#f2c21b', '#1a1a1a', 'FLOHMARKT', 'Festplatz am Anger', 'jeden 1. Samstag'],
    ['#b3262e', '#ffffff', 'ZIRKUS', 'Fantasia', 'Nur 5 Tage!'],
    ['#2f7d4a', '#ffffff', 'Mehr Grün', 'Bürgerliste Lindental', 'Ihre Stimme zählt'],
    ['#f4f1ea', '#20304a', 'KONZERT', 'Stadtkapelle', 'Sa 20 Uhr · Stadthalle'],
    ['#e9762b', '#ffffff', 'Miteinander', 'Wählergemeinschaft Anger', 'Für unser Viertel'],
  ];
  posters.forEach((q, i) => {
    const x = i * 170;
    const y = 416;
    g.fillStyle = '#e9e9e4';
    g.fillRect(x, y, 168, 236);
    g.fillStyle = q[0];
    g.fillRect(x + 5, y + 5, 158, 226);
    if (i === 3 || i === 5) {
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      g.arc(x + 84, y + 84, 34, 0, TAU);
      g.fill();
      g.fillStyle = q[0];
      g.beginPath();
      g.arc(x + 84, y + 76, 13, 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(x + 84, y + 112, 24, Math.PI, 0);
      g.fill();
    } else {
      g.fillStyle = 'rgba(255,255,255,0.2)';
      for (let k = 0; k < 7; k++) {
        g.beginPath();
        g.arc(x + 20 + r() * 128, y + 60 + r() * 70, 6 + r() * 18, 0, TAU);
        g.fill();
      }
    }
    let f = 27;
    g.font = 'bold ' + f + 'px Arial';
    while (g.measureText(q[2]).width > 146) {
      f -= 2;
      g.font = 'bold ' + f + 'px Arial';
    }
    txt(q[2], x + 84, y + (i === 3 || i === 5 ? 150 : 34), 'bold ' + f + 'px Arial', q[1]);
    txt(q[3], x + 84, y + 180, 'bold 13px Arial', q[1]);
    txt(q[4], x + 84, y + 204, '13px Arial', q[1]);
  });
  const boards = [
    ['#22282c', '#f4f1e6', 'Mittagstisch', '7,90 €'],
    ['#22282c', '#f4f1e6', 'Kaffee +', 'Kuchen 4,50'],
    ['#b3262e', '#ffffff', 'ANGEBOT', '-20 %'],
    ['#f6f3ea', '#c0392b', 'Eis', 'Kugel 1,50'],
    ['#2f5d3a', '#f4f1e6', 'Frisch', 'vom Markt'],
    ['#f2c21b', '#1a1a1a', 'NEU', 'Jetzt geöffnet'],
  ];
  boards.forEach((q, i) => {
    const b = CLUT.board(i);
    g.fillStyle = '#8a6a48';
    g.fillRect(b[0], b[1], 128, 180);
    g.fillStyle = q[0];
    g.fillRect(b[0] + 8, b[1] + 8, 112, 164);
    txt(q[2], b[0] + 64, b[1] + 62, (i < 2 ? 'italic ' : '') + 'bold 19px Georgia', q[1]);
    txt(q[3], b[0] + 64, b[1] + 104, 'bold 20px Arial', q[1]);
    g.fillStyle = q[1];
    g.fillRect(b[0] + 30, b[1] + 132, 68, 2);
  });
  {
    const b = CLUT.pschein;
    g.fillStyle = '#44505c';
    g.fillRect(b[0], b[1], 128, 180);
    g.fillStyle = '#1d4a9a';
    g.fillRect(b[0] + 10, b[1] + 8, 108, 46);
    txt('P', b[0] + 30, b[1] + 32, 'bold 34px Arial', '#fff');
    txt('Park-', b[0] + 80, b[1] + 23, 'bold 14px Arial', '#fff');
    txt('schein', b[0] + 80, b[1] + 40, 'bold 14px Arial', '#fff');
    g.fillStyle = '#a9c3a0';
    g.fillRect(b[0] + 18, b[1] + 64, 60, 30);
    g.fillStyle = '#16181a';
    g.fillRect(b[0] + 90, b[1] + 66, 20, 6);
    g.fillStyle = '#2fa84f';
    g.beginPath();
    g.arc(b[0] + 100, b[1] + 88, 7, 0, TAU);
    g.fill();
    g.fillStyle = '#c0392b';
    g.beginPath();
    g.arc(b[0] + 100, b[1] + 108, 7, 0, TAU);
    g.fill();
    g.fillStyle = '#e9e9e4';
    g.fillRect(b[0] + 16, b[1] + 102, 62, 34);
    for (let k = 0; k < 5; k++) {
      g.fillStyle = '#555';
      g.fillRect(b[0] + 20, b[1] + 107 + k * 6, 30 + r() * 22, 2);
    }
    g.fillStyle = '#111';
    g.fillRect(b[0] + 26, b[1] + 148, 76, 20);
  }
  {
    const b = CLUT.plan;
    g.fillStyle = '#f7f7f2';
    g.fillRect(b[0], b[1], 128, 180);
    g.fillStyle = '#f2c21b';
    g.fillRect(b[0], b[1], 128, 26);
    txt('Linie 12', b[0] + 44, b[1] + 14, 'bold 15px Arial', '#1a1a1a');
    txt('H', b[0] + 108, b[1] + 14, 'bold 18px Arial', '#1f7a3a');
    for (let y = 0; y < 16; y++) {
      txt(String(5 + y), b[0] + 12, b[1] + 38 + y * 8.6, 'bold 7px Arial', '#111');
      for (let k = 0; k < 4 + (y % 3); k++) {
        g.fillStyle = '#444';
        g.fillRect(b[0] + 24 + k * 14, b[1] + 36 + y * 8.6, 9, 3);
      }
      g.fillStyle = '#ccc';
      g.fillRect(b[0] + 4, b[1] + 42.5 + y * 8.6, 120, 0.6);
    }
  }
  {
    const b = CLUT.sticker;
    g.fillStyle = '#b4b8b2';
    g.fillRect(b[0], b[1], 256, 180);
    for (let i = 0; i < 16; i++) {
      const x = b[0] + 12 + r() * 200;
      const y = b[1] + 10 + r() * 130;
      const w = 18 + r() * 34;
      const h = 14 + r() * 30;
      g.save();
      g.translate(x + w / 2, y + h / 2);
      g.rotate(rr(-0.4, 0.4));
      g.fillStyle =
        'hsl(' + Math.floor(r() * 360) + ',' + Math.floor(rr(35, 80)) + '%,' + Math.floor(rr(40, 75)) + '%)';
      g.fillRect(-w / 2, -h / 2, w, h);
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillRect(-w / 2 + 3, -2, w - 6, 3);
      g.restore();
    }
    g.strokeStyle = 'rgba(20,20,24,0.8)';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    let x = b[0] + 30;
    const y = b[1] + 150;
    g.moveTo(x, y);
    for (let i = 0; i < 8; i++) {
      x += rr(14, 28);
      g.quadraticCurveTo(x - 12, y - rr(20, 50), x, b[1] + 150 + rr(-12, 12));
    }
    g.stroke();
  }
  {
    const b = CLUT.awning;
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#f4f1ea' : '#c0392b';
      g.fillRect(b[0] + i * 32, b[1], 32, 64);
    }
  }
  for (let i = 0; i < 4; i++) {
    const b = CLUT.goods(i);
    const hue = [28, 100, 350, 55][i];
    g.fillStyle = '#6b5236';
    g.fillRect(b[0], b[1], 64, 64);
    for (let k = 0; k < 30; k++) {
      g.fillStyle = 'hsl(' + (hue + rr(-14, 14)) + ',' + rr(60, 85) + '%,' + rr(40, 60) + '%)';
      g.beginPath();
      g.arc(b[0] + 8 + r() * 48, b[1] + 8 + r() * 48, 6, 0, TAU);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function buildClutter(scene, M, rows, PL, put, parkTrees) {
  const r = mulberry32(606);
  const rr = (a, b) => a + (b - a) * r();
  const pick = (a) => a[Math.floor(r() * a.length)];
  const gb = new GeoB();
  const sg = new GeoB();
  const frame = (x, z, ry) => ({ x, z, ax: Math.cos(ry), az: -Math.sin(ry), fx: Math.sin(ry), fz: Math.cos(ry), ry });
  const Pt = (F, a, f, y) => [F.x + F.ax * a + F.fx * f, y, F.z + F.az * a + F.fz * f];
  const occ = (F, a0, a1, f0, f1, y0, y1) => {
    if (y0 < 0.5 && y1 - y0 >= 0.3)
      occAdd(
        [
          [a0, f0],
          [a1, f0],
          [a1, f1],
          [a0, f1],
        ].map(([a, f]) => {
          const w = Pt(F, a, f, 0);
          return [w[0], w[2]];
        }),
        'prop',
        'clutter',
        true,
      );
  };
  const box = (F, hex, a0, a1, f0, f1, y0, y1, k) => {
    gb.color(hex, k);
    gb.box((a, f, y) => Pt(F, a, f, y), a0, a1, f0, f1, y0, y1);
    occ(F, a0, a1, f0, f1, y0, y1);
  };
  const prism = (F, hex, ca, cf, r0, r1, y0, y1, n, k) => {
    gb.color(hex, k);
    {
      const R = Math.max(r0, r1);
      occ(F, ca - R, ca + R, cf - R, cf + R, y0, y1);
    }
    const q = (i, rad, y) => Pt(F, ca + Math.cos((i * TAU) / n) * rad, cf + Math.sin((i * TAU) / n) * rad, y);
    for (let i = 0; i < n; i++) {
      gb.quad(q(i, r0, y0), q(i + 1, r0, y0), q(i + 1, r1, y1), q(i, r1, y1));
      if (r1 > 0.01) gb.tri(Pt(F, ca, cf, y1), q(i, r1, y1), q(i + 1, r1, y1));
    }
  };
  const uv = (c) => [(c[0] + 1) / 1024, 1 - (c[1] + c[3] - 1) / 1024, (c[0] + c[2] - 1) / 1024, 1 - (c[1] + 1) / 1024];
  const plate = (F, a, f, y0, w, h, cell, dir, both, lean) => {
    const sgn = dir[0] === '-' ? -1 : 1;
    const ax = dir.slice(-1) === 'a';
    const nx = sgn * (ax ? F.ax : F.fx);
    const nz = sgn * (ax ? F.az : F.fz);
    const rx = nz;
    const rz = -nx;
    const C = Pt(F, a, f, y0);
    const q = uv(cell);
    const l = lean || 0;
    sg.color(0xffffff);
    sg.quadUV(
      [C[0] - (rx * w) / 2 + nx * l, y0, C[2] - (rz * w) / 2 + nz * l],
      [C[0] + (rx * w) / 2 + nx * l, y0, C[2] + (rz * w) / 2 + nz * l],
      [C[0] + (rx * w) / 2, y0 + h, C[2] + (rz * w) / 2],
      [C[0] - (rx * w) / 2, y0 + h, C[2] - (rz * w) / 2],
      q[0],
      q[1],
      q[2],
      q[3],
    );
    if (both) {
      const F2 = { x: F.x - nx * 0.025, z: F.z - nz * 0.025, ax: F.ax, az: F.az, fx: F.fx, fz: F.fz };
      plate(F2, a, f, y0, w, h, cell, (sgn > 0 ? '-' : '') + (ax ? 'a' : 'f'), false, lean);
    }
  };
  const side = (e, s, sd, o) => {
    const p = e.poly.at(s);
    return frame(p.x - p.dz * sd * o, p.z + p.dx * sd * o, Math.atan2(p.dz * sd, -p.dx * sd));
  };
  const town = M.edgeList.filter((e) => e.town && e.core && !e.lot);
  const grp = new Map();
  town.forEach((e) => grp.set(e, e));
  const find = (e) => {
    while (grp.get(e) !== e) e = grp.get(e);
    return e;
  };
  for (const n of M.nodeList) {
    const A = (n.arms || []).filter((a) => a.e.town && a.d);
    for (let i = 0; i < A.length; i++)
      for (let j = i + 1; j < A.length; j++)
        if (
          A[i].e.kind === A[j].e.kind &&
          A[i].d.x * A[j].d.x + A[i].d.z * A[j].d.z < -0.9 &&
          grp.has(A[i].e) &&
          grp.has(A[j].e)
        )
          grp.set(find(A[i].e), find(A[j].e));
  }
  const names = [];
  const nameOf = new Map();
  let ni = 0;
  for (const e of town) {
    const g0 = find(e);
    if (!nameOf.has(g0)) {
      const nm =
        e.name ||
        e.street ||
        (e.kind === 'main' && !names.includes('Hauptstraße')
          ? 'Hauptstraße'
          : STREET_NAMES[ni++ % STREET_NAMES.length]);
      let k = names.indexOf(nm);
      if (k < 0) {
        names.push(nm);
        k = names.length - 1;
      }
      nameOf.set(g0, k % 16);
    }
  }
  const nameCell = (e) => CLUT.name(nameOf.get(find(e)) || 0);
  let jn = 0;
  for (const n of M.nodeList) {
    if (!n.arms || n.arms.length < 3 || n.type === 'portal' || n.type === 'rampend' || n.type === 'roundabout')
      continue;
    const A = n.arms.filter((a) => a.e.town && a.e.sw && a.d && grp.has(a.e));
    if (A.length < 2) continue;
    jn++;
    const corner = (a, back, along) => {
      const o = a.e.hw + a.e.sw - back;
      const t = (a.trim || 8) + along;
      return frame(n.x + a.d.x * t - a.d.z * o, n.z + a.d.z * t + a.d.x * o, Math.atan2(-a.d.z, a.d.x));
    };
    {
      const a = A[jn % A.length];
      const b = A[(jn + 1) % A.length];
      const F = corner(a, 0.3, 0.9);
      const Fb = frame(F.x, F.z, Math.atan2(-b.d.z, b.d.x));
      box(F, 0x8a8f96, -0.03, 0.03, -0.03, 0.03, 0, 2.95);
      plate(F, 0, 0.035, 2.45, 0.95, 0.19, nameCell(a.e), 'f', true);
      plate(Fb, 0, 0.035, 2.68, 0.95, 0.19, nameCell(b.e), 'f', true);
    }
    if (jn % 2 === 0) {
      const a = A[(jn + 2) % A.length];
      const F = corner(a, 0.35, 2.2);
      box(F, 0x9aa0a6, -0.035, 0.035, -0.035, 0.035, 0, 3.1);
      for (let k = 0; k < 3; k++) {
        const Fk = frame(F.x, F.z, F.ry + (k === 1 ? Math.PI / 2 : 0));
        plate(Fk, (k % 2 ? -1 : 1) * 0.48, 0.04, 2.25 + k * 0.27, 0.9, 0.225, CLUT.way((jn + k * 3) % 8), 'f', true);
      }
    }
    if (r() < 0.7) {
      const a = A[(jn + 1) % A.length];
      const n2 = 1 + Math.floor(r() * 3);
      for (let k = 0; k < n2; k++) {
        const F0 = corner(a, rr(0.4, 0.9), rr(3.2, 6.5));
        const F = frame(F0.x, F0.z, r() * TAU);
        const col = pick([0x23b5a8, 0xf07a1a, 0x8bd13a]);
        const lie = k === 2 || r() < 0.2;
        occ(F, -0.6, 0.6, -0.6, 0.6, 0, 1);
        const B = lie
          ? (hex, a0, a1, f0, f1, y0, y1) => {
              gb.color(hex);
              gb.box((aa, f, y) => Pt(F, aa, y, 0.135 + (f + 0.25) * 0.5), a0, a1, f0, f1, y0, y1);
            }
          : (hex, a0, a1, f0, f1, y0, y1) => box(F, hex, a0, a1, f0, f1, 0.13 + y0, 0.13 + y1);
        B(0x2a2d31, -0.45, 0.4, -0.07, 0.07, 0.07, 0.13);
        B(0x1a1a1a, -0.55, -0.4, -0.03, 0.03, 0, 0.18);
        B(0x1a1a1a, 0.42, 0.57, -0.03, 0.03, 0, 0.18);
        B(col, 0.4, 0.46, -0.03, 0.03, 0.1, 1.05);
        B(0x2a2d31, 0.38, 0.48, -0.24, 0.24, 1.03, 1.08);
      }
    }
  }
  town.forEach((e, ei) => {
    const s0 = e.trimA + 8;
    const s1 = e.len - e.trimB - 8;
    if (e.bay) {
      const F = side(e, e.bay.s1 + 1.5, e.bay.side, e.hw + 2.5 + 0.5);
      box(F, 0x4a5560, -0.2, 0.2, -0.15, 0.15, 0, 1.5);
      box(F, 0x20252a, -0.24, 0.24, -0.2, 0.2, 1.5, 1.56);
      box(F, 0x1b2a44, -0.22, 0.22, -0.16, 0.16, 1.7, 1.73);
      box(F, 0x6b7076, -0.02, 0.02, -0.02, 0.02, 1.56, 1.7);
      plate(F, 0, 0.155, 0.72, 0.36, 0.5, CLUT.pschein, 'f');
    }
    if (e.bus) {
      const F = side(e, e.bus.s + 3, e.bus.side, e.hw + 3.1 + 0.55);
      box(F, 0x4b5057, -0.03, 0.03, -0.03, 0.03, 0, 1.2);
      box(F, 0x4b5057, -0.27, 0.27, -0.03, 0.03, 1.15, 1.95);
      plate(F, 0, 0.035, 1.2, 0.48, 0.7, CLUT.plan, 'f');
      plate(F, 0, -0.035, 1.2, 0.48, 0.7, CLUT.plan, '-f');
    }
    if (e.sw)
      for (let s = s0 + rr(10, 40); s < s1; s += rr(70, 120)) {
        const sd = r() < 0.5 ? 1 : -1;
        if (e.bus && Math.abs(s - e.bus.s) < 20) continue;
        if (e.bay && e.bay.side === sd && s > e.bay.s0 - 4 && s < e.bay.s1 + 4) continue;
        const F = side(e, s, sd, e.hw + e.sw - 0.22);
        const w = rr(0.35, 0.55);
        box(F, 0xb4b8b2, -w, w, -0.17, 0.17, 0.13, 1.25);
        box(F, 0x8f938e, -w - 0.03, w + 0.03, -0.2, 0.2, 1.25, 1.29);
        plate(F, 0, 0.175, 0.3, w * 1.9, 0.9, CLUT.sticker, 'f');
      }
  });
  for (const nm of ['lamp_led', 'lamp_peitsche'])
    (PL[nm] || []).forEach((q, i) => {
      if (i % 3 === 2) return;
      const F = frame(q.x, q.z, q.ry);
      const c = (i * 5 + (nm.length % 3)) % 6;
      box(F, 0xf2f2ee, -0.035, 0.035, -0.32, 0.32, 1.75, 2.63);
      plate(F, 0.04, 0, 1.77, 0.6, 0.84, CLUT.poster(c), 'a');
      plate(F, -0.04, 0, 1.77, 0.6, 0.84, CLUT.poster((c + 1 + (i % 2) * 2) % 6), '-a');
    });
  let scaf = 0;
  rows.forEach((row, ri) =>
    row.list.forEach((b, i) => {
      const hw = b.w / 2;
      const hd = b.dp / 2;
      const e = row.e;
      const kerb = hd + b.front - e.hw;
      if (b.da != null)
        plate(b, b.da - 0.98, hd + 0.02, 1.85, 0.27, 0.2, CLUT.num((i * 2 + (row.side > 0 ? 0 : 1)) % 32), 'f');
      if (b.shop) {
        const nm = SHOPS[b.si || 0][0];
        const cafe = /Café|Eis|Pizz|Bäck|Döner/.test(nm);
        const y = 0.13;
        if (r() < 0.55) {
          const a = rr(-hw + 0.8, hw - 0.8);
          const F = frame(
            Pt(b, a, hd + rr(1.0, 1.5), 0)[0],
            Pt(b, a, hd + 1.2, 0)[2],
            Math.atan2(b.ax, b.az) + rr(-0.15, 0.15),
          );
          const c = CLUT.board(cafe ? pick([0, 1, 3]) : pick([2, 4, 5]));
          plate(F, 0, 0.02, y, 0.52, 0.86, c, 'f', false, 0.2);
          plate(F, 0, -0.02, y, 0.52, 0.86, c, '-f', false, 0.2);
        }
        if (cafe && e.sw >= 2) {
          const uc = pick([0xb3262e, 0xf4f1ea, 0x2f6b46, 0xe0a81c, 0x2d5c88]);
          const n2 = Math.min(3, Math.floor(b.w / 3.2));
          for (let k = 0; k < n2; k++) {
            const a = -hw + 1.6 + k * ((b.w - 3.2) / Math.max(1, n2 - 1));
            const f = hd + 0.95;
            prism(b, 0x8a8f94, a, f, 0.04, 0.04, y, y + 0.72, 6);
            prism(b, 0xe9e6de, a, f, 0.36, 0.36, y + 0.7, y + 0.74, 10);
            for (const da of [-0.62, 0.62]) {
              box(b, 0x3a3f45, a + da - 0.2, a + da + 0.2, f - 0.2, f + 0.2, y + 0.42, y + 0.46);
              box(
                b,
                0x3a3f45,
                a + da + Math.sign(da) * 0.17,
                a + da + Math.sign(da) * 0.2,
                f - 0.2,
                f + 0.2,
                y + 0.46,
                y + 0.86,
              );
              for (const q of [-0.17, 0.17])
                box(b, 0x9aa0a6, a + da + q - 0.015, a + da + q + 0.015, f - 0.17, f + 0.17, y, y + 0.42);
            }
            if (k % 2 === 0) {
              prism(b, 0xd9d5cb, a, f + 0.02, 0.025, 0.025, y, y + 2.4, 5);
              prism(b, uc, a, f + 0.02, 1.25, 0.02, y + 2.05, y + 2.42, 8);
            }
          }
        } else if (r() < 0.5) {
          const a = rr(-hw + 1, hw - 1.6);
          const F = frame(Pt(b, a, hd + 0.5, 0)[0], Pt(b, a, hd + 0.5, 0)[2], Math.atan2(b.fx, b.fz));
          if (/Blumen|Getränke|Kiosk|Metzg|Bücher/.test(nm)) {
            box(F, 0x6b5236, -0.9, 0.9, -0.3, 0.3, y, y + 0.55);
            for (let k = 0; k < 3; k++) {
              const q = uv(CLUT.goods((k + i) % 4));
              const x0 = -0.88 + k * 0.6;
              sg.color(0xffffff);
              sg.quadUV(
                Pt(F, x0, 0.3, y + 0.56),
                Pt(F, x0 + 0.56, 0.3, y + 0.56),
                Pt(F, x0 + 0.56, -0.28, y + 0.8),
                Pt(F, x0, -0.28, y + 0.8),
                q[0],
                q[1],
                q[2],
                q[3],
              );
            }
          } else
            for (let k = 0, n2 = 2 + Math.floor(r() * 3); k < n2; k++)
              box(
                frame(F.x, F.z, F.ry + rr(-0.12, 0.12)),
                pick([0x2f7d4a, 0x2a62c4, 0xb3262e, 0x26292d, 0xe0a81c]),
                -0.3,
                0.3,
                -0.2,
                0.2,
                y + k * 0.29,
                y + k * 0.29 + 0.28,
              );
        }
      }
      if (b.zone && !b.bay && ri % 3 === 0 && e.sw) {
        const f = kerb - 0.45;
        const a0 = rr(-hw + 0.5, hw - 2);
        for (let k = 0, n2 = 1 + Math.floor(r() * 2); k < n2; k++) {
          const w = Pt(b, a0 + k * 0.66, f, 0);
          put('wheeliebin', w[0], w[2], Math.atan2(b.fx, b.fz) + rr(-0.2, 0.2), {
            y: 0.13,
            c: pick([0x2c5fa8, 0x3a3d40, 0xe8c516, 0x6b4a2e]),
          });
        }
        if (r() < 0.6) {
          const at = Pt(b, a0 + 1.6, f - 0.2, 0);
          const onWay = occFind(occRect(at[0], at[2], 0, -0.9, 0.9, -0.9, 0.9), 0, (o) => o.kind === 'drive');
          const sack = onWay ? () => {} : prism;
          for (let k = 0, n2 = 2 + Math.floor(r() * 3); k < n2; k++)
            sack(
              b,
              0xe9d23a,
              a0 + 1.4 + (k % 2) * 0.42 + rr(-0.05, 0.05),
              f - Math.floor(k / 2) * 0.36,
              0.2,
              0.09,
              0.13,
              0.13 + rr(0.32, 0.46),
              6,
              rr(0.85, 1),
            );
        }
      }
      if (!b.urban && !b.hedge && b.floors >= 2 && scaf < 5 && r() < 0.16) {
        scaf++;
        const H = b.floors * 3 + 0.3;
        const f0 = hd + 0.2;
        const f1 = hd + 0.95;
        const n2 = Math.max(2, Math.round(b.w / 2.4));
        for (let k = 0; k <= n2; k++) {
          const a = -hw + k * (b.w / n2);
          for (const f of [f0, f1]) box(b, 0xa9aeb4, a - 0.025, a + 0.025, f - 0.025, f + 0.025, 0, H + 0.9);
        }
        for (let y = 2.1; y < H + 0.5; y += 2) {
          box(b, 0xa07a48, -hw, hw, f0, f1, y, y + 0.045);
          box(b, 0xa9aeb4, -hw, hw, f1 - 0.02, f1 + 0.02, y + 1.0, y + 1.04);
          box(b, 0xa9aeb4, -hw, hw, f1 - 0.02, f1 + 0.02, y + 0.5, y + 0.53);
          box(b, 0xa07a48, -hw, hw, f1 - 0.015, f1 + 0.015, y + 0.045, y + 0.19);
        }
        if (b.front - b.sd > 3.6) {
          const F = frame(
            Pt(b, hw - 2.2, hd + 2.4, 0)[0],
            Pt(b, hw - 2.2, hd + 2.4, 0)[2],
            Math.atan2(b.fx, b.fz) + Math.PI / 2 + rr(-0.1, 0.1),
          );
          const sc = pick([0xd9a31a, 0x2d5c88, 0xb3521e]);
          box(F, sc, -0.75, 0.75, -1.3, 1.3, 0.06, 0.5, 0.9);
          box(F, sc, -0.85, 0.85, -1.65, 1.65, 0.5, 1.12);
          box(F, 0x8d877c, -0.78, 0.78, -1.55, 1.55, 1.12, 1.2);
          box(F, 0x7b6a55, -0.5, 0.3, -1.0, 0.2, 1.2, 1.34);
        }
      }
    }),
  );
  for (const L of SCENERY.parks || []) {
    const sq = L.kind === 'square';
    const small = L.hl < 9 || L.hd < 9;
    const hd = Math.min(L.hd, 13);
    const hl = Math.min(L.hl, 18);
    const sh = L.hd - hd;
    const ry = Math.atan2(L.fx, L.fz);
    const K = { x: L.x + L.fx * sh, z: L.z + L.fz * sh, ax: L.ax, az: L.az, fx: L.fx, fz: L.fz };
    const gq = (hex, a0, a1, f0, f1, y, k) => {
      gb.color(hex, k);
      gb.quad(Pt(K, a0, f0, y), Pt(K, a1, f0, y), Pt(K, a1, f1, y), Pt(K, a0, f1, y));
    };
    const lotTrees = (n, clear) => {
      for (let i = 0; i < n; i++) {
        const a = rr(-L.hl + 2.5, L.hl - 2.5);
        const f = rr(-L.hd + 2.5, L.hd - 3);
        const ka = a;
        const kf = f - sh;
        if (clear && clear(ka, kf)) continue;
        const w = Pt(L, a, f, 0);
        parkTrees.push({ x: w[0], z: w[2], k: rr(0.45, 0.8), sp: pick([0, 1, 2, 1]) });
      }
    };
    if (small) {
      lotTrees(Math.round((L.hl * L.hd) / 30));
      continue;
    }
    gb.color(sq ? 0x8a857c : 0x4f8540);
    gb.quad(
      Pt(L, -L.hl, -L.hd, 0.03),
      Pt(L, L.hl, -L.hd, 0.03),
      Pt(L, L.hl, L.hd + (sq ? 1.2 : 0), 0.03),
      Pt(L, -L.hl, L.hd + (sq ? 1.2 : 0), 0.03),
    );
    if (!sq) {
      gq(0xb8a983, -1.1, 1.1, 2.5, hd + 1.2, 0.045);
      gq(0xb8a983, -hl + 2, hl - 2, -0.9, 0.9, 0.045);
      if (sh > 4) gq(0xb8a983, -1.1, 1.1, -2 * sh - hd + 2, -2.5, 0.045);
    }
    prism(K, sq ? 0x8f8a80 : 0xb8a983, 0, 0, 4.4, 4.4, 0.03, 0.05, 16);
    function stall(sa, sf) {
      const F = frame(Pt(K, sa, sf, 0)[0], Pt(K, sa, sf, 0)[2], ry);
      for (const [a, f] of [
        [-1.3, -0.8],
        [1.3, -0.8],
        [-1.3, 0.8],
        [1.3, 0.8],
      ])
        box(F, 0xd9d5cb, a - 0.03, a + 0.03, f - 0.03, f + 0.03, 0, f > 0 ? 2.1 : 2.45);
      const q = uv(CLUT.awning);
      sg.color(0xffffff);
      sg.quadUV(
        Pt(F, -1.5, 1.1, 2.05),
        Pt(F, 1.5, 1.1, 2.05),
        Pt(F, 1.5, -0.95, 2.5),
        Pt(F, -1.5, -0.95, 2.5),
        q[0],
        q[1],
        q[2],
        q[3],
      );
      sg.quadUV(
        Pt(F, 1.5, 1.1, 2.04),
        Pt(F, -1.5, 1.1, 2.04),
        Pt(F, -1.5, -0.95, 2.49),
        Pt(F, 1.5, -0.95, 2.49),
        q[0],
        q[1],
        q[2],
        q[3],
      );
      box(F, 0x8a6a48, -1.25, 1.25, -0.1, 0.75, 0.05, 0.8);
      for (let k = 0; k < 4; k++) {
        const g2 = uv(CLUT.goods(k));
        const x0 = -1.2 + k * 0.6;
        sg.quadUV(
          Pt(F, x0, 0.74, 0.82),
          Pt(F, x0 + 0.56, 0.74, 0.82),
          Pt(F, x0 + 0.56, 0.0, 1.05),
          Pt(F, x0, 0.0, 1.05),
          g2[0],
          g2[1],
          g2[2],
          g2[3],
        );
      }
    }
    prism(K, 0xb9b4a8, 0, 0, 1.75, 1.75, 0.05, 0.5, 12);
    prism(K, 0x5b9bbf, 0, 0, 1.5, 1.5, 0.5, 0.51, 12);
    prism(K, 0xa9a498, 0, 0, 0.22, 0.16, 0.5, 1.25, 8);
    prism(K, 0xb9b4a8, 0, 0, 0.3, 0.62, 1.25, 1.4, 10);
    prism(K, 0x7fb6d3, 0, 0, 0.56, 0.56, 1.4, 1.41, 10);
    for (const [a, f] of [
      [3.4, 2.6],
      [-3.4, 2.6],
      [3.4, -2.6],
      [-3.4, -2.6],
    ]) {
      const w = Pt(K, a, f, 0);
      put('bench', w[0], w[2], Math.atan2(K.x - w[0], K.z - w[2]));
    }
    for (const [a, f] of [
      [4.3, 0.2],
      [-1.7, hd - 0.6],
    ]) {
      const w = Pt(K, a, f, 0);
      put('bin', w[0], w[2], ry);
    }
    for (const [a, f] of [
      [-4.6, 3.4],
      [4.6, -3.4],
      [hl - 4, 0],
      [-hl + 4, 0],
    ]) {
      const w = Pt(K, a, f, 0);
      put('lamp_post', w[0], w[2], ry);
    }
    const hedge = (a0, f0, a1, f1) => {
      const D = Math.hypot(a1 - a0, f1 - f0);
      const n = Math.max(1, Math.round(D / 2.5));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const w = Pt(L, a0 + (a1 - a0) * t, f0 + (f1 - f0) * t, 0);
        put('hedge', w[0], w[2], ry + (Math.abs(a1 - a0) < 0.1 ? Math.PI / 2 : 0), { s: [D / n / 2.5, rr(0.8, 1), 1] });
      }
    };
    if (!sq) {
      hedge(-L.hl, -L.hd, L.hl, -L.hd);
      hedge(-L.hl, -L.hd, -L.hl, L.hd);
      hedge(L.hl, -L.hd, L.hl, L.hd);
    }
    if (sq) {
      for (const a of [-9, 5.5, 9.5]) if (Math.abs(a) < hl - 2) stall(a, hd - 3.2);
      lotTrees(Math.round((L.hl * L.hd) / 110), (a, f) => Math.hypot(a, f) < 7 || f > hd - 7);
      continue;
    }
    const px = Math.min(hl - 6, 10);
    const pf = -hd / 2 - 1;
    gq(0xdccb9e, px - 4.5, px + 4.5, pf - 3.2, pf + 3.2, 0.048);
    for (const [a0, a1, f0, f1] of [
      [px - 4.6, px + 4.6, pf - 3.3, pf - 3.2],
      [px - 4.6, px + 4.6, pf + 3.2, pf + 3.3],
      [px - 4.6, px - 4.5, pf - 3.2, pf + 3.2],
      [px + 4.5, px + 4.6, pf - 3.2, pf + 3.2],
    ])
      box(K, 0x8a6a48, a0, a1, f0, f1, 0, 0.2);
    {
      const a = px - 2.6;
      for (const f of [pf - 1.4, pf + 1.4])
        for (const da of [-0.5, 0.5]) {
          gb.color(0xc0392b);
          gb.box((aa, ff, y) => Pt(K, aa + da * (1 - y / 2.3), ff, y), a - 0.04, a + 0.04, f - 0.04, f + 0.04, 0, 2.3);
        }
      box(K, 0xc0392b, a - 0.05, a + 0.05, pf - 1.5, pf + 1.5, 2.26, 2.36);
      for (const f of [pf - 0.6, pf + 0.6]) {
        box(K, 0x26292d, a - 0.1, a + 0.1, f - 0.22, f + 0.22, 0.5, 0.54);
        for (const q of [-0.2, 0.2]) box(K, 0x70757b, a - 0.008, a + 0.008, f + q - 0.008, f + q + 0.008, 0.54, 2.26);
      }
    }
    {
      const a = px + 1.2;
      const f = pf + 1.2;
      for (const [da, df] of [
        [-0.45, -0.45],
        [0.45, -0.45],
        [-0.45, 0.45],
        [0.45, 0.45],
      ])
        box(K, 0x2d5c88, a + da - 0.04, a + da + 0.04, f + df - 0.04, f + df + 0.04, 0, 2.1);
      box(K, 0xe0a81c, a - 0.5, a + 0.5, f - 0.5, f + 0.5, 1.25, 1.31);
      box(K, 0x2d5c88, a - 0.5, a + 0.5, f - 0.5, f + 0.5, 2.1, 2.16);
      gb.color(0xd8dde2);
      gb.quad(
        Pt(K, a - 0.3, f - 0.5, 1.3),
        Pt(K, a + 0.3, f - 0.5, 1.3),
        Pt(K, a + 0.3, f - 3.0, 0.12),
        Pt(K, a - 0.3, f - 3.0, 0.12),
      );
      for (const q of [-0.32, 0.32]) {
        gb.color(0xc0392b);
        gb.box(
          (aa, ff, y) => Pt(K, aa, ff, y + 1.3 - (f - 0.5 - ff) * (1.18 / 2.5)),
          a + q - 0.02,
          a + q + 0.02,
          f - 3.0,
          f - 0.5,
          0,
          0.14,
        );
      }
      for (let k = 0; k < 4; k++)
        box(K, 0x70757b, a - 0.25, a + 0.25, f + 0.5, f + 0.54, 0.25 + k * 0.28, 0.29 + k * 0.28);
    }
    {
      const a = px + 1.5;
      const f = pf - 1.8;
      box(K, 0x2f7d4a, a - 0.08, a + 0.08, f - 0.12, f + 0.12, 0, 0.5);
      gb.color(0xe0a81c);
      gb.box((aa, ff, y) => Pt(K, aa, ff, y + (aa - a) * 0.16), a - 1.6, a + 1.6, f - 0.1, f + 0.1, 0.5, 0.56);
    }
    stall(-5.5, hd - 2.6);
    lotTrees(
      Math.max(12, Math.round((L.hl * L.hd) / 45)),
      (a, f) =>
        Math.hypot(a, f) < 6.5 ||
        Math.abs(f) < 2.2 ||
        Math.abs(a) < 2.5 ||
        (Math.abs(a - px) < 5.8 && Math.abs(f - pf) < 4.4) ||
        (Math.abs(a + 5.5) < 3 && f > hd - 5),
    );
  }
  const tex = clutterAtlas(names);
  if (gb.n) {
    const m = gb.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.name = 'clutter';
    scene.add(m);
  }
  if (sg.n) {
    const m = sg.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, map: tex }));
    m.name = 'clutter_signs';
    m.castShadow = false;
    scene.add(m);
  }
  SCENERY.clutterTex = tex;
}
function blobUpdate(px, pz) {
  const B = SCENERY.blob;
  if (!B) return;
  const A = B.instanceMatrix.array;
  let n = 0;
  for (const list of [TR.parked, TR.veh, TR.ab])
    for (const v of list || []) {
      if (n >= B.userData.cap || !v.len || v.type === 'bike' || v.type === 'ped') continue;
      const dx = v.x - px;
      const dz = v.z - pz;
      if (dx * dx + dz * dz > 8100) continue;
      const c = Math.cos(v.h);
      const s = Math.sin(v.h);
      const L = v.len * 1.06;
      const W = (v.wid || 1.8) * 1.12;
      const o = n++ * 16;
      A[o] = c * L;
      A[o + 1] = 0;
      A[o + 2] = s * L;
      A[o + 3] = 0;
      A[o + 4] = 0;
      A[o + 5] = 1;
      A[o + 6] = 0;
      A[o + 7] = 0;
      A[o + 8] = -s * W;
      A[o + 9] = 0;
      A[o + 10] = c * W;
      A[o + 11] = 0;
      A[o + 12] = v.x;
      A[o + 13] = 0.016;
      A[o + 14] = v.z;
      A[o + 15] = 1;
    }
  B.count = n;
  B.visible = n > 0;
  B.instanceMatrix.needsUpdate = true;
}
function propMaterials() {
  const base = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lampM = new THREE.MeshLambertMaterial({ vertexColors: true });
  lampM.userData.envGlow = 1;
  return {
    base,
    lamp_led: lampM,
    lamp_peitsche: lampM,
    lamp_post: lampM,
    hedge: new THREE.MeshLambertMaterial({ vertexColors: true, map: hedgeTexture() }),
    shelter_glass: new THREE.MeshLambertMaterial({
      color: 0xb6d0da,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    shelter_lit: new THREE.MeshBasicMaterial({ map: posterTexture(1, 256, 512, 7), side: THREE.DoubleSide }),
    litfass_poster: new THREE.MeshLambertMaterial({ vertexColors: true, map: posterTexture(6, 1024, 256, 3) }),
    fence_metal: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    satdish: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}
function fallbackTrees(scene, trees) {
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.24, 1, 6).translate(0, 0.5, 0),
    new THREE.MeshLambertMaterial({ color: 0x5b4636 }),
    trees.length,
  );
  const crown = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial(),
    trees.length,
  );
  trees.forEach((t, i) => {
    d.rotation.set(0, t.ry, 0);
    d.position.set(t.x, 0, t.z);
    d.scale.set(t.k, 3.4 * t.k, t.k);
    d.updateMatrix();
    trunk.setMatrixAt(i, d.matrix);
    d.position.set(t.x, 5 * t.k, t.z);
    d.scale.set(2.5 * t.k, 2.9 * t.k, 2.5 * t.k);
    d.updateMatrix();
    crown.setMatrixAt(i, d.matrix);
    crown.setColorAt(i, col.setHex(0x4a7a3a));
  });
  trunk.frustumCulled = crown.frustumCulled = false;
  trunk.castShadow = crown.castShadow = true;
  scene.add(trunk, crown);
}

const OCC = { cell: 4, grid: new Map(), log: [], swept: false, stamp: 0, dims: {}, low: new Map() };
SCENERY.occLog = OCC.log;
SCENERY.drives = [];
function occRect(cx, cz, h, x0, x1, z0, z1, m) {
  m = m || 0;
  const c = Math.cos(h);
  const s = Math.sin(h);
  return [
    [x0 - m, z0 - m],
    [x1 + m, z0 - m],
    [x1 + m, z1 + m],
    [x0 - m, z1 + m],
  ].map(([a, b]) => [cx + c * a - s * b, cz + s * a + c * b]);
}
function occGap(A, B) {
  let best = -1e9;
  for (const P of [A, B])
    for (let i = 0; i < P.length; i++) {
      const p0 = P[i];
      const p1 = P[(i + 1) % P.length];
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (L < 1e-6) continue;
      const nx = (p1[1] - p0[1]) / L;
      const nz = (p0[0] - p1[0]) / L;
      let a0 = 1e9;
      let a1 = -1e9;
      let b0 = 1e9;
      let b1 = -1e9;
      for (const q of A) {
        const t = q[0] * nx + q[1] * nz;
        if (t < a0) a0 = t;
        if (t > a1) a1 = t;
      }
      for (const q of B) {
        const t = q[0] * nx + q[1] * nz;
        if (t < b0) b0 = t;
        if (t > b1) b1 = t;
      }
      const g = Math.max(b0 - a1, a0 - b1);
      if (g > best) best = g;
    }
  return best;
}
function occBox(P) {
  let x0 = 1e9;
  let x1 = -1e9;
  let z0 = 1e9;
  let z1 = -1e9;
  for (const p of P) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    z0 = Math.min(z0, p[1]);
    z1 = Math.max(z1, p[1]);
  }
  return [x0, x1, z0, z1];
}
function occAdd(P, kind, name, log) {
  const o = { P, kind, name, bb: occBox(P), t: 0 };
  const C = OCC.cell;
  const b = o.bb;
  for (let i = Math.floor(b[0] / C); i <= Math.floor(b[1] / C); i++)
    for (let j = Math.floor(b[2] / C); j <= Math.floor(b[3] / C); j++) {
      const k = i * 100003 + j;
      const l = OCC.grid.get(k);
      if (l) l.push(o);
      else OCC.grid.set(k, [o]);
    }
  if (log) OCC.log.push(o);
  return o;
}
function occFind(P, m, keep) {
  const C = OCC.cell;
  const b = occBox(P);
  const st = ++OCC.stamp;
  const M = typeof m === 'function' ? 0.5 : m;
  for (let i = Math.floor((b[0] - M) / C); i <= Math.floor((b[1] + M) / C); i++)
    for (let j = Math.floor((b[2] - M) / C); j <= Math.floor((b[3] + M) / C); j++) {
      const l = OCC.grid.get(i * 100003 + j);
      if (!l) continue;
      for (const o of l) {
        if (o.t === st) continue;
        o.t = st;
        if (keep && !keep(o)) continue;
        const mm = typeof m === 'function' ? m(o) : m;
        if (o.bb[0] > b[1] + mm || o.bb[1] < b[0] - mm || o.bb[2] > b[3] + mm || o.bb[3] < b[2] - mm) continue;
        if (occGap(P, o.P) < mm) return o;
      }
    }
  return null;
}
function occLowBox(g) {
  let b = OCC.low.get(g);
  if (b) return b;
  const p = g.attributes && g.attributes.position;
  b = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, y0: 1e9, y1: -1e9 };
  if (p)
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
    }
  if (p)
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > b.y0 + 2.2) continue;
      const x = p.getX(i);
      const z = p.getZ(i);
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (z < b.z0) b.z0 = z;
      if (z > b.z1) b.z1 = z;
    }
  OCC.low.set(g, b);
  return b;
}
const OCC_EDGE = /hedge|fence|wall_garden/;
const OVERHEAD = 2;
function occFoot(g, mw, v3) {
  const b = occLowBox(g);
  if (!(b.x1 > b.x0)) return null;
  const C = [
    [b.x0, b.z0],
    [b.x1, b.z0],
    [b.x1, b.z1],
    [b.x0, b.z1],
  ].map(([x, z]) => {
    v3.set(x, b.y0, z).applyMatrix4(mw);
    return [v3.x, v3.z, v3.y];
  });
  v3.set(0, b.y1, 0).applyMatrix4(mw);
  const top = v3.y;
  v3.set(0, b.y0, 0).applyMatrix4(mw);
  const h = top - v3.y;
  const y0 = C[0][2];
  const ext = Math.max(
    Math.hypot(C[1][0] - C[0][0], C[1][1] - C[0][1]),
    Math.hypot(C[3][0] - C[0][0], C[3][1] - C[0][1]),
  );
  if (h < 0.3 || y0 > 0.6 || ext > 3.2 || !isFinite(ext)) return null;
  return C.map((c) => [c[0], c[1]]);
}
function occSweep() {
  if (OCC.swept || !scene) return;
  OCC.swept = true;
  const skip = new Set();
  const m = new THREE.Matrix4();
  const m2 = new THREE.Matrix4();
  const v3 = new THREE.Vector3();
  for (const o of [].concat(VR.list || [], [VR.lamp, VR.flash])) if (o) skip.add(o);
  if (SCENERY.blob) skip.add(SCENERY.blob);
  if (TREES.imp) skip.add(TREES.imp);
  for (const t of TREES.vars || []) for (const k of ['leaf', 'wood', 'wood1']) if (t[k]) skip.add(t[k]);
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (
      !o.isMesh ||
      !o.geometry ||
      skip.has(o) ||
      o.userData.occSkip ||
      (carGroup && (o === carGroup || o.parent === carGroup)) ||
      o.parent === camera
    )
      return;
    const kind = OCC_EDGE.test(o.name || '') ? 'edge' : 'prop';
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m2.multiplyMatrices(o.matrixWorld, m);
        const P = occFoot(o.geometry, m2, v3);
        if (P) occAdd(P, kind, o.name);
      }
    } else {
      const P = occFoot(o.geometry, o.matrixWorld, v3);
      if (P) occAdd(P, kind, o.name);
    }
  });
  for (const t of TREES.list) {
    const r = 0.3 * (t.k || 1);
    occAdd(occRect(t.x, t.z, 0, -r, r, -r, r), 'prop', 'tree');
  }
}
function vehFoot(v, mx, mz) {
  mx = mx || 0;
  mz = mz == null ? mx : mz;
  let b = null;
  let s = 1;
  if (v.type === 'car' && VR.parts) {
    if (!v._k) vehStyle(v);
    b = occVehDim(v._k) || occVehDim('hatch');
    s = v._s || 1;
  } else if (v.type === 'bus' && VR.parts) b = occVehDim('bus');
  if (!b) {
    const hl = Math.max(v.len || 4.3, v.type === 'car' ? 4.85 : 0) / 2;
    const hw = Math.max(v.wid || 1.8, v.type === 'car' ? 2.2 : 0) / 2;
    return occRect(v.x, v.z, v.h, -hl - mx, hl + mx, -hw - mz, hw + mz);
  }
  return occRect(v.x, v.z, v.h, b[0] * s - mx, b[1] * s + mx, b[2] * s - mz, b[3] * s + mz);
}
function occVehDim(k) {
  if (k in OCC.dims) return OCC.dims[k];
  const parts = VR.parts[k];
  let r = null;
  if (parts && parts.length) {
    const bb = new THREE.Box3();
    for (const q of parts) {
      if (!q.m.geometry.boundingBox) q.m.geometry.computeBoundingBox();
      bb.union(q.m.geometry.boundingBox);
    }
    r = [bb.min.x, bb.max.x, bb.min.z, bb.max.z];
  }
  return (OCC.dims[k] = r);
}
function kerbBlocked(v) {
  occSweep();
  const x = v.x;
  const z = v.z;
  const c = Math.cos(v.h);
  const s = Math.sin(v.h);
  const free = () => {
    const P = vehFoot(v, 0);
    const PM = vehFoot(v, 0.3, 0.1);
    if (
      occFind(PM, 0, (o) => o.kind === 'prop') ||
      occFind(
        P,
        (o) => (o.kind === 'edge' ? 0.02 : 0.05),
        (o) => o.kind !== 'prop',
      )
    )
      return false;
    for (const w of TR.parked || [])
      if (w !== v && w.len && Math.abs(w.x - v.x) < 16 && Math.abs(w.z - v.z) < 16 && occGap(P, vehFoot(w, 0)) < 0.3)
        return false;
    return true;
  };
  for (const ds of [0, -0.8, 0.8, -1.6, 1.6]) {
    v.x = x + c * ds;
    v.z = z + s * ds;
    v._k = null;
    if (free()) return false;
  }
  v.x = x;
  v.z = z;
  v._k = null;
  return true;
}
setKerbCheck(kerbBlocked);
