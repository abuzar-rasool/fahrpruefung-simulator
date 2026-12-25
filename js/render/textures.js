import * as THREE from 'three';
import { TAU, mulberry32 } from '../core/util.js';
import { LEAF_SCALE, smallLeaves } from './atlas.js';
import { RAIL } from './road-geom.js';

function once(make) {
  let made = null;
  return () => (made ??= make());
}

export function tileTexture(draw, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size || 256;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function windowTile(style) {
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

export function shopTile() {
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

export function roofTile() {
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

export function claddingTile() {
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

export function curtainWallTile() {
  return tileTexture((g) => {
    const r = mulberry32(23);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const x = tx * 256;
        const y = ty * 256;
        const pane = g.createLinearGradient(x, y, x + 90, y + 200);
        const tone = 196 + r() * 34;
        pane.addColorStop(0, `rgb(${tone + 14},${tone + 22},${tone + 26})`);
        pane.addColorStop(0.5, `rgb(${tone - 34},${tone - 24},${tone - 18})`);
        pane.addColorStop(1, `rgb(${tone - 62},${tone - 52},${tone - 44})`);
        g.fillStyle = pane;
        g.fillRect(x, y, 256, 256);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        if (r() < 0.6) g.fillRect(x + 8, y + 8, 116, 30 + r() * 70);
        g.fillStyle = '#cfd4d6';
        g.fillRect(x, y + 204, 256, 44);
        g.fillStyle = 'rgba(20,26,32,0.55)';
        g.fillRect(x, y + 198, 256, 7);
        g.fillStyle = 'rgba(20,26,32,0.4)';
        g.fillRect(x, y + 248, 256, 8);
        for (const [at, width] of [
          [0, 14],
          [126, 8],
        ]) {
          g.fillStyle = '#e8ebec';
          g.fillRect(x + at, y, width, 256);
          g.fillStyle = 'rgba(16,22,28,0.5)';
          g.fillRect(x + at + width, y, 5, 256);
        }
      }
  }, 512);
}

export function officeGlowTile() {
  return tileTexture((g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const x = tx * 256;
        const y = ty * 256;
        const light = g.createLinearGradient(0, y, 0, y + 198);
        light.addColorStop(0, '#fff8e6');
        light.addColorStop(0.35, '#d8cba8');
        light.addColorStop(1, '#6d6450');
        g.fillStyle = light;
        g.fillRect(x + 19, y, 107, 198);
        g.fillRect(x + 139, y, 117, 198);
      }
  }, 512);
}

export function windowGlowTile(style) {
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

export function shopGlowTile() {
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

export function wireTexture() {
  const t = tileTexture((g) => {
    g.fillStyle = '#3a4239';
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 2, 64);
    for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 64, 2);
  }, 64);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const hedgeTexture = once(() =>
  tileTexture((g) => {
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
          const turn = r() * TAU;
          if ([x + dx, y + dy].some((at) => at < -s - 1 || at > 257 + s)) continue;
          g.save();
          g.translate(x + dx, y + dy);
          g.rotate(turn);
          g.beginPath();
          g.ellipse(0, 0, s, s * 0.55, 0, 0, TAU);
          g.fill();
          g.restore();
        }
    }
  }),
);

const grassPicture = once(() => {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = mulberry32(4711);
  g.fillStyle = 'rgb(204,205,201)';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) {
    const x = r() * size;
    const y = r() * size;
    const radius = 24 + r() * 70;
    const tone = r() < 0.5 ? '120,128,110' : '246,244,214';
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        const blot = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, radius);
        blot.addColorStop(0, 'rgba(' + tone + ',0.2)');
        blot.addColorStop(1, 'rgba(' + tone + ',0)');
        g.fillStyle = blot;
        g.fillRect(x + dx - radius, y + dy - radius, 2 * radius, 2 * radius);
      }
  }
  g.lineCap = 'round';
  for (let i = 0; i < 20000; i++) {
    const v = 152 + r() * 103;
    const k = r();
    const tint = k < 0.2 ? [1, 0.98, 0.85] : k < 0.5 ? [0.91, 0.97, 0.89] : [0.97, 1, 0.94];
    g.strokeStyle = 'rgb(' + tint.map((t) => Math.round(v * t)).join(',') + ')';
    g.lineWidth = 0.8 + r() * 0.9;
    const x = r() * size;
    const y = r() * size;
    const lean = (r() - 0.5) * 5;
    const length = 3 + r() * 7;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + lean * 0.3, y - length * 0.6, x + lean, y - length);
    g.stroke();
  }
  return c;
});

export function grassTexture() {
  const t = new THREE.CanvasTexture(grassPicture());
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const roadPaintPicture = once(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const random = mulberry32(113);
  ctx.fillStyle = '#f8f7f1';
  ctx.fillRect(0, 0, 256, 256);
  for (let chip = 0; chip < 1800; chip++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.fillStyle = random() < 0.16 ? '#777a79' : '#d1cfc6';
    ctx.fillRect(x, y, 1 + random() * 2.2, 1 + random() * 3.4);
  }
  return canvas;
});

export function roadPaintTexture() {
  const texture = new THREE.CanvasTexture(roadPaintPicture());
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.anisotropy = 8;
  return texture;
}

export function railTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 4;
  const ctx = canvas.getContext('2d');
  const scale = canvas.width / (RAIL.outer - RAIL.inner);
  let from = 0;
  for (const { width, colour } of RAIL.across) {
    ctx.fillStyle = colour;
    ctx.fillRect(from * scale, 0, width * scale, canvas.height);
    from += width;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

const pavingPicture = once(() => {
  const S = 1024;
  const N = 16;
  const q = S / N;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = mulberry32(9);
  g.fillStyle = '#8f8c86';
  g.fillRect(0, 0, S, S);
  for (let y = 0; y < N; y++)
    for (let x = -1; x < N; x++) {
      const v = 208 + Math.round((r() - 0.5) * 26) - (r() < 0.07 ? 22 : 0);
      const w = Math.round((r() - 0.5) * 6);
      const ox = x * q + ((y % 2) * q) / 2;
      g.fillStyle = 'rgb(' + (v + w) + ',' + v + ',' + (v - w - 2) + ')';
      g.fillRect(ox + 1.5, y * q + 1.5, q - 3, q - 3);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(ox + 1.5, y * q + 1.5, q - 3, 2);
      g.fillStyle = 'rgba(0,0,0,0.07)';
      g.fillRect(ox + 1.5, y * q + q - 4, q - 3, 2.5);
    }
  for (let i = 0; i < 26000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
    g.fillRect(r() * S, r() * S, 2, 2);
  }
  for (let i = 0; i < 16; i++) {
    const x = r() * S;
    const y = r() * S;
    const k = 30 + r() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, k);
    gr.addColorStop(0, 'rgba(60,55,45,0.10)');
    gr.addColorStop(1, 'rgba(60,55,45,0)');
    g.fillStyle = gr;
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        g.setTransform(1, 0, 0, 1, dx, dy);
        g.fillRect(x - k, y - k, 2 * k, 2 * k);
      }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = r() < 0.6 ? 'rgba(40,40,40,0.28)' : 'rgba(235,235,230,0.35)';
    g.beginPath();
    g.arc(r() * S, r() * S, 1.5 + r() * 2, 0, 6.3);
    g.fill();
  }
  return c;
});

export function pavingTexture() {
  const t = new THREE.CanvasTexture(pavingPicture());
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  t.repeat.set(0.75, 0.75);
  t.macro = 0.1;
  return t;
}

const asphaltPicture = once(() => {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = mulberry32(77);
  const lat = (n) => {
    const a = new Float32Array(n * n);
    for (let i = 0; i < a.length; i++) a[i] = r();
    return a;
  };
  const sm = (a, n, u, v) => {
    const x = u * n;
    const y = v * n;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const i0 = x0 % n;
    const i1 = (x0 + 1) % n;
    const j0 = (y0 % n) * n;
    const j1 = ((y0 + 1) % n) * n;
    return (a[j0 + i0] * (1 - fx) + a[j0 + i1] * fx) * (1 - fy) + (a[j1 + i0] * (1 - fx) + a[j1 + i1] * fx) * fy;
  };
  const n1 = lat(6);
  const n2 = lat(24);
  const n3 = lat(96);
  const img = g.createImageData(S, S);
  const d = img.data;
  for (let y = 0, i = 0; y < S; y++)
    for (let x = 0; x < S; x++, i += 4) {
      const u = x / S;
      const v = y / S;
      const k = r();
      let val =
        198 +
        (sm(n1, 6, u, v) - 0.5) * 20 +
        (sm(n2, 24, u, v) - 0.5) * 20 +
        (sm(n3, 96, u, v) - 0.5) * 16 +
        (r() - 0.5) * 34;
      if (k < 0.022) val += 26 + r() * 30;
      else if (k > 0.982) val -= 34;
      d[i] = val + 1;
      d[i + 1] = val;
      d[i + 2] = val - 2;
      d[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let k = 0; k < 7; k++) {
    let x = r() * S;
    let y = r() * S;
    let a = r() * 6.3;
    const pts = [[x, y]];
    const n = 14 + Math.floor(r() * 26);
    for (let i = 0; i < n; i++) {
      a += (r() - 0.5) * 1.1;
      x += Math.cos(a) * 14;
      y += Math.sin(a) * 14;
      pts.push([x, y]);
    }
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        g.strokeStyle = 'rgba(30,30,34,0.42)';
        g.lineWidth = 1.3;
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(p[0] + dx, p[1] + dy) : g.moveTo(p[0] + dx, p[1] + dy)));
        g.stroke();
      }
  }
  return c;
});

export function asphaltTexture() {
  const t = new THREE.CanvasTexture(asphaltPicture());
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  t.repeat.set(0.5, 0.5);
  t.macro = 0.16;
  return t;
}

export const SHOPS = [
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

const fasciaStyles = new Map([
  ['fielmann', ['#212424', '#fafafa', 'Fielmann', '36px Arial']],
  ['schwanen apotheke am markt', ['#eeede6', '#444953', 'SCHWANEN APOTHEKE', '32px Arial']],
  ['dm', ['#f6f5ee', '#172d6b', 'dm', 'italic bold 46px Arial']],
  ['rewe', ['#bd1926', '#ffffff', 'REWE', 'bold 46px Arial']],
  ['kfc', ['#ae2131', '#ffffff', 'KFC', 'italic bold 44px Georgia']],
  ['pizza hut', ['#292323', '#fff4e8', 'Pizza Hut', 'italic bold 38px Georgia']],
  ['o2', ['#10336f', '#ffffff', 'O₂', '44px Arial']],
  ['woolworth', ['#b31a2b', '#ffffff', 'WOOLWORTH', 'bold 36px Arial']],
  ['tedi', ['#144677', '#f9d126', 'TEDi', 'bold 42px Arial']],
]);

export function storefrontSigns(labels) {
  const c = document.createElement('canvas');
  c.width = 448;
  c.height = 64 * labels.length;
  const g = c.getContext('2d');
  const colours = [
    ['#184c46', '#fff2ce'],
    ['#28364a', '#f6e1ba'],
    ['#762f2a', '#fff6df'],
    ['#f3e8cd', '#342722'],
    ['#343137', '#f5eee1'],
    ['#193f5f', '#ffffff'],
  ];
  labels.forEach(([name, kind], i) => {
    const y = i * 64;
    let key = 0;
    for (const ch of name) key = (key * 31 + ch.charCodeAt(0)) >>> 0;
    const style = fasciaStyles.get(name.toLowerCase());
    const [bg, ink] = style || SHOPS[kind]?.slice(1) || colours[key % colours.length];
    g.fillStyle = bg;
    g.fillRect(0, y, c.width, 64);
    g.fillStyle = ink;
    if (style) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = style[3];
      g.fillText(style[2], 224, y + 34, 402);
      return;
    }
    g.globalAlpha = 0.6;
    g.fillRect(16, y + 7, 416, 1);
    g.fillRect(16, y + 56, 416, 1);
    g.globalAlpha = 1;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const font = key % 3 === 0 ? 'Georgia' : 'Arial';
    g.font = 'bold 38px ' + font;
    if (g.measureText(name).width > 550 && name.includes(' ')) {
      const middle = name.length / 2;
      const split = [...name.matchAll(/ /g)]
        .map((m) => m.index)
        .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
      g.font = 'bold 22px ' + font;
      g.fillText(name.slice(0, split), 224, y + 22, 402);
      g.fillText(name.slice(split + 1), 224, y + 44, 402);
    } else g.fillText(name, 224, y + 34, 402);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function shopSigns() {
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

export function leafAtlas() {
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
    if (cl.k === 'fir') return;
    const drawn = document.createElement('canvas');
    drawn.width = drawn.height = 256;
    drawn.getContext('2d').drawImage(c, ox, oy, 256, 256, 0, 0, 256, 256);
    g.clearRect(ox, oy, 256, 256);
    smallLeaves(g, (to, size) => to.drawImage(drawn, 0, 0, size, size), ox, oy, 256, LEAF_SCALE[i]);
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

export function barkTexture() {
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

export function posterTexture(n, w, h, seed) {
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

export function signTexture(text) {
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

export function displayWindows(base, glow) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 2560;
  const g = c.getContext('2d');
  g.scale(2, 2);
  const rect = (colour, x, y, w, h) => {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
  };
  const oval = (colour, x, y, w, h) => {
    g.fillStyle = colour;
    g.beginPath();
    g.ellipse(x, y, w, h, 0, 0, TAU);
    g.fill();
  };
  const rand = mulberry32(278);
  for (let i = 0; i < 5; i++) {
    g.save();
    g.translate(0, (4 - i) * 256);
    g.drawImage(base.image, 0, 0, 256, 256);
    if (i === 0 || i === 4 || glow) {
      g.restore();
      continue;
    }
    g.save();
    g.beginPath();
    g.rect(15, 68, 226, 158);
    g.clip();
    rect('#1a2328', 15, 68, 226, 158);
    rect('#55504a', 33, 80, 190, 115);
    rect('#a79a83', 33, 80, 190, 23);
    rect('#272724', 33, 102, 190, 6);
    for (const x of [70, 188]) {
      rect('#24211d', x, 75, 1, 25);
      oval('#32281e', x, 102, 12, 6);
      oval('#ffe8ac', x, 105, 10, 2);
      const pool = g.createRadialGradient(x, 105, 0, x, 105, 52);
      pool.addColorStop(0, 'rgba(255,200,112,.4)');
      pool.addColorStop(1, 'rgba(255,172,78,0)');
      rect(pool, x - 52, 70, 104, 96);
    }
    if (i === 1) {
      for (const x of [65, 187]) {
        rect('#2b2724', x - 24, 112, 48, 53);
        rect('#8c9da1', x - 21, 115, 42, 45);
        rect('#ded4bd', x - 21, 115, 4, 45);
        rect('#241f1b', x - 33, 162, 66, 8);
        rect('#b6aca1', x - 3, 181, 6, 30);
        oval('#5a5754', x, 210, 17, 3);
        rect('#191b1d', x - 17, 156, 34, 32);
        rect('#49332c', x - 14, 159, 28, 21);
        rect('#161517', x - 9, 148, 18, 8);
        for (const side of [-1, 1]) rect('#aea9a2', x + side * 20 - 2, 170, 4, 14);
      }
    } else if (i === 2) {
      for (const y of [145, 188, 222]) {
        rect('#7e583a', 19, y, 217, 7);
        for (let x = 28; x < 236; x += 22) {
          rect('#a76646', x - 7, y - 14, 14, 14);
          rect('#d4936a', x - 9, y - 14, 18, 3);
          const col = ['#f5d490', '#e57a7b', '#f4e3ce', '#b15173', '#f49d3c'][Math.floor(rand() * 5)];
          for (let k = 0; k < 22; k++) {
            const dx = (rand() - 0.5) * 23;
            const rise = rand() * 15;
            oval(k % 2 ? '#376039' : '#698245', x + dx, y - 16 - rise, 3, 5);
            oval(col, x + dx, y - 19 - rise, 1 + rand() * 2, 1 + rand() * 2);
          }
        }
      }
    } else {
      for (const y of [143, 171, 199]) {
        rect('#483228', 37, y, 180, 4);
        for (let x = 48; x < 218; x += 20) {
          oval('#aa5624', x, y - 6, 9, 6);
          oval('#dca15b', x, y - 8, 8, 4);
          rect('#fcdead', x - 4, y - 10, 2, 4);
        }
      }
      rect('#795132', 27, 204, 202, 25);
    }
    const reflection = g.createLinearGradient(0, 68, 0, 226);
    reflection.addColorStop(0, 'rgba(139,186,222,.54)');
    reflection.addColorStop(0.55, 'rgba(57,96,132,.18)');
    reflection.addColorStop(1, 'rgba(17,29,44,.57)');
    rect(reflection, 15, 68, 226, 158);
    g.fillStyle = 'rgba(217,235,255,.09)';
    g.beginPath();
    g.moveTo(14, 183);
    g.lineTo(115, 68);
    g.lineTo(163, 68);
    g.lineTo(23, 226);
    g.lineTo(14, 226);
    g.fill();
    rect('#20282b', 15, 95, 226, 4);
    rect('#20282b', 125, 68, 6, 158);
    rect('#74848a', 126, 68, 1, 158);
    g.restore();
    g.restore();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  base.dispose();
  return texture;
}
