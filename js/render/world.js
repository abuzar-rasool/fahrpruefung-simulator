import { buildPlaces } from './places.js';
import { trafficPose } from './motion.js';
import { ownLean, trafficLean } from './car-lean.js';
import { noteInstanceBounds } from './mirror-batches.js';
import { fleetLevel } from './fleet.js';
import { crowdStart, drawAdult, drawRider, crowdEnd } from './crowd.js';
import * as THREE from 'three';
import './light.js';
import { articulate, peopleMeshes } from './people.js';
import { CRANK, cycleMeshes } from './riding.js';
import { transitDetails } from './transit.js';
import { busPassengers, pavementWalkers } from './walkers.js';
import { heightAt } from '../core/levels.js';
import { junctionHeight, profileLine, roadProfiles } from './road-height.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODELS } from '../data/models.js';
import { MODELS_TRAFFIC, MODELS_TRAFFIC_META } from '../data/models_traffic.js';
import { Poly, TAU, clamp, mulberry32 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP, buildMap, realTown, sigState } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import {
  WALK_Y,
  GeomBatch,
  dashes,
  edgeSurface,
  portalReach,
  RoadMask,
  junctionSurface,
  rectXZ,
  ribbon,
  wallStrip,
  wideOf,
} from './road-geom.js';
import { besideCrossing, paintArrows, paintJunction, paintRoadLines, roadGlyph } from './road-markings.js';
import { TR, railClosed } from '../sim/traffic.js';
import { buildScenery } from './scenery.js';
import { P } from '../sim/player.js';
import { MODELS_PROPS } from '../data/models_props.js';
import { SIGN_IMG } from '../data/signs.js';
import { asphaltTexture, grassTexture, pavingTexture, roadPaintTexture } from './textures.js';
import { PLATES } from './plates.js';
import { PIC_ONLY, plateRatio, streetProps } from './streetprops.js';

const SIGN_PICS = {};
function loadSignImage(code, done) {
  const im = new Image();
  im.onload = () => {
    SIGN_PICS[code] = im;
    done();
  };
  im.onerror = () => done();
  im.src = SIGN_IMG[code];
}

const LAMP_PROPS = !!MODELS_PROPS.street;

export const W3 = { sig: null, wrng: mulberry32(20261110), lod2: null };
const REAL_BUILDINGS = {
  offenbach: () => import('../data/buildings_offenbach.js'),
  hanau: () => import('../data/buildings_hanau.js'),
};
export const wr = (a, b) => a + (b - a) * W3.wrng();

function signFinder(kinds) {
  return (pick) => {
    const hit = kinds.find(([t]) => pick(t));
    const q = hit && hit[1];
    return q && { type: hit[0], x: (q[0] + q[3]) / 2, z: (q[2] + q[4]) / 2, y: (q[1] + q[5]) / 2, nx: q[6], nz: q[7] };
  };
}

export class Batch extends GeomBatch {
  mesh(mat, flat) {
    const g = new THREE.BufferGeometry();
    if (flat)
      for (let i = 0; i < this.n; i++) {
        this.uv[i * 2] = this.pos[i * 3] * 0.22;
        this.uv[i * 2 + 1] = this.pos[i * 3 + 2] * 0.22;
      }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (flat) {
      for (let i = 0; i < this.idx.length; i += 3) {
        const [a, b, c] = [this.idx[i] * 3, this.idx[i + 1] * 3, this.idx[i + 2] * 3];
        const abx = this.pos[b] - this.pos[a];
        const abz = this.pos[b + 2] - this.pos[a + 2];
        const acx = this.pos[c] - this.pos[a];
        const acz = this.pos[c + 2] - this.pos[a + 2];
        if (abx * acz > abz * acx) {
          const second = this.idx[i + 1];
          this.idx[i + 1] = this.idx[i + 2];
          this.idx[i + 2] = second;
        }
      }
    }
    g.setIndex(this.idx);
    if (flat) {
      const nn = new Float32Array(this.pos.length);
      for (let i = 1; i < nn.length; i += 3) nn[i] = 1;
      g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    } else g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }
}

function signCanvas(type) {
  const big = /^(ort|exit|ab|z30|vb|fstr|dir)/.test(type);
  const plate = /^(zz|ow_|uml|sn:|hs:)/.test(type);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  const m = S / 2;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const pic = SIGN_PICS[type];
  if (pic) {
    const k = Math.min(S / pic.width, (plate ? S * 0.48 : S) / pic.height);
    const w = pic.width * k;
    const h = pic.height * k;
    g.drawImage(pic, (S - w) / 2, (S - h) / 2, w, h);
    return { canvas: c, big, plate, ratio: plateRatio(type), real: true };
  }
  const ring = (num) => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(m, m, 120, 0, TAU);
    g.fill();
    g.lineWidth = 30;
    g.strokeStyle = '#c8102e';
    g.beginPath();
    g.arc(m, m, 105, 0, TAU);
    g.stroke();
    g.fillStyle = '#111';
    g.font = 'bold ' + (num.length > 2 ? 96 : 118) + 'px Arial';
    g.fillText(num, m, m + 6);
  };
  const poly = (pts, fill, stroke, lw) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.lineWidth = lw;
      g.strokeStyle = stroke;
      g.stroke();
    }
  };
  const board = (col, border) => {
    g.fillStyle = border;
    g.fillRect(4, 44, 248, 168);
    g.fillStyle = col;
    g.fillRect(12, 52, 232, 152);
  };
  if (/^l\d+$/.test(type)) ring(type.slice(1));
  else if (type === 'z30' || type === 'z30end') {
    g.fillStyle = '#222';
    g.fillRect(30, 2, 196, 252);
    g.fillStyle = '#fff';
    g.fillRect(36, 8, 184, 240);
    g.save();
    g.translate(m, 100);
    g.scale(0.62, 0.62);
    g.translate(-m, -m);
    ring('30');
    g.restore();
    g.fillStyle = '#111';
    g.font = 'bold 50px Arial';
    g.fillText('ZONE', m, 214);
    if (type === 'z30end') {
      g.fillStyle = 'rgba(255,255,255,0.72)';
      g.fillRect(36, 8, 184, 240);
      g.strokeStyle = '#333';
      g.lineWidth = 5;
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(52 + i * 9, 236);
        g.lineTo(196 + i * 9, 20);
        g.stroke();
      }
    }
  } else if (type === 'yield') {
    poly(
      [
        [10, 22],
        [246, 22],
        [m, 240],
      ],
      '#c8102e',
    );
    poly(
      [
        [58, 50],
        [198, 50],
        [m, 186],
      ],
      '#fff',
    );
  } else if (type === 'stop') {
    const p = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      p.push([m + 124 * Math.cos(a), m + 124 * Math.sin(a)]);
    }
    poly(p, '#fff');
    const q = p.map((v) => [m + (v[0] - m) * 0.93, m + (v[1] - m) * 0.93]);
    poly(q, '#c8102e');
    g.fillStyle = '#fff';
    g.font = 'bold 78px Arial';
    g.fillText('STOP', m, m + 5);
  } else if (type === 'prio') {
    poly(
      [
        [m, 6],
        [250, m],
        [m, 250],
        [6, m],
      ],
      '#fff',
      '#222',
      4,
    );
    poly(
      [
        [m, 44],
        [212, m],
        [m, 212],
        [44, m],
      ],
      '#f7c600',
    );
  } else if (type === 'round') {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(m, m, 124, 0, TAU);
    g.fill();
    g.fillStyle = '#0a4ea3';
    g.beginPath();
    g.arc(m, m, 116, 0, TAU);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 20;
    for (let i = 0; i < 3; i++) {
      const a0 = (i * TAU) / 3 + 0.5;
      const a1 = a0 + 1.35;
      g.beginPath();
      g.arc(m, m, 66, -a0, -a1, true);
      g.stroke();
      const ex = m + 66 * Math.cos(-a1);
      const ey = m + 66 * Math.sin(-a1);
      const t = -a1 - Math.PI / 2;
      poly(
        [
          [ex + 30 * Math.cos(t), ey + 30 * Math.sin(t)],
          [ex + 24 * Math.cos(t + 2.4), ey + 24 * Math.sin(t + 2.4)],
          [ex + 24 * Math.cos(t - 2.4), ey + 24 * Math.sin(t - 2.4)],
        ],
        '#fff',
      );
    }
  } else if (type === 'zebra') {
    g.fillStyle = '#fff';
    g.fillRect(8, 8, 240, 240);
    g.fillStyle = '#0a4ea3';
    g.fillRect(16, 16, 224, 224);
    poly(
      [
        [m, 34],
        [228, 216],
        [28, 216],
      ],
      '#fff',
    );
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(m + 4, 92, 13, 0, TAU);
    g.fill();
    g.strokeStyle = '#111';
    g.lineWidth = 13;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(m + 2, 110);
    g.lineTo(m - 4, 152);
    g.lineTo(m - 30, 196);
    g.moveTo(m - 4, 152);
    g.lineTo(m + 26, 196);
    g.moveTo(m + 2, 118);
    g.lineTo(m - 30, 140);
    g.moveTo(m + 2, 118);
    g.lineTo(m + 30, 138);
    g.stroke();
    g.lineWidth = 9;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(66 + i * 40, 208);
      g.lineTo(84 + i * 40, 208);
      g.stroke();
    }
  } else if (type === 'bike') {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(m, m, 124, 0, TAU);
    g.fill();
    g.fillStyle = '#0a4ea3';
    g.beginPath();
    g.arc(m, m, 116, 0, TAU);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 11;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(78, 156, 36, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(178, 156, 36, 0, TAU);
    g.stroke();
    g.beginPath();
    g.moveTo(78, 156);
    g.lineTo(112, 100);
    g.lineTo(160, 100);
    g.lineTo(178, 156);
    g.moveTo(112, 100);
    g.lineTo(132, 156);
    g.lineTo(78, 156);
    g.moveTo(132, 156);
    g.lineTo(160, 100);
    g.moveTo(104, 86);
    g.lineTo(124, 86);
    g.moveTo(160, 100);
    g.lineTo(154, 78);
    g.lineTo(172, 76);
    g.stroke();
  } else if (type === 'ortA' || type === 'ortE') {
    board('#f7d417', '#111');
    g.fillStyle = '#111';
    g.font = 'bold 44px Arial';
    g.fillText('Neustadt', m, type === 'ortE' ? 150 : 112);
    if (type === 'ortA') {
      g.font = '26px Arial';
      g.fillText('Kreis Fahrland', m, 160);
    } else {
      g.font = '26px Arial';
      g.fillText('Altdorf 4 km', m, 92);
      g.fillRect(12, 116, 232, 4);
      g.strokeStyle = '#c8102e';
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(24, 196);
      g.lineTo(232, 126);
      g.stroke();
    }
  } else if (type === 'ab' || type === 'abend') {
    g.fillStyle = '#fff';
    g.fillRect(20, 20, 216, 216);
    g.fillStyle = '#0a4ea3';
    g.fillRect(28, 28, 200, 200);
    poly(
      [
        [92, 216],
        [112, 60],
        [118, 60],
        [124, 216],
      ],
      '#fff',
    );
    poly(
      [
        [132, 216],
        [138, 60],
        [144, 60],
        [164, 216],
      ],
      '#fff',
    );
    g.fillStyle = '#fff';
    g.fillRect(56, 96, 144, 16);
    g.fillRect(70, 112, 10, 24);
    g.fillRect(176, 112, 10, 24);
    if (type === 'abend') {
      g.strokeStyle = '#c8102e';
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(36, 220);
      g.lineTo(220, 36);
      g.stroke();
    }
  } else if (type === 'exit500' || type === 'exit') {
    board('#0a4ea3', '#fff');
    g.fillStyle = '#fff';
    g.font = 'bold 40px Arial';
    if (type === 'exit500') {
      g.fillText('Neustadt', m, 104);
      g.font = 'bold 44px Arial';
      g.fillText('500 m', m, 158);
    } else {
      g.fillText('Ausfahrt', m - 28, 128);
      g.strokeStyle = '#fff';
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(186, 164);
      g.lineTo(228, 96);
      g.stroke();
      poly(
        [
          [234, 82],
          [232, 122],
          [204, 104],
        ],
        '#fff',
      );
    }
  } else if (/^bake/.test(type)) {
    const k = +type.slice(4);
    g.fillStyle = '#fff';
    g.fillRect(78, 4, 100, 248);
    g.strokeStyle = '#0a4ea3';
    g.lineWidth = 26;
    g.save();
    g.beginPath();
    g.rect(82, 8, 92, 240);
    g.clip();
    for (let i = 0; i < k; i++) {
      const y = 60 + i * 70 + (3 - k) * 35;
      g.beginPath();
      g.moveTo(70, y + 30);
      g.lineTo(186, y - 30);
      g.stroke();
    }
    g.restore();
  } else if (type === 'halt') {
    g.fillStyle = '#1c7a3a';
    g.beginPath();
    g.arc(m, m, 122, 0, TAU);
    g.fill();
    g.fillStyle = '#f7d417';
    g.beginPath();
    g.arc(m, m, 104, 0, TAU);
    g.fill();
    g.fillStyle = '#1c7a3a';
    g.font = 'bold 170px Arial';
    g.fillText('H', m, m + 10);
  } else if (type === 'andreas') {
    g.lineCap = 'butt';
    for (const a of [0.42, -0.42]) {
      g.save();
      g.translate(m, m);
      g.rotate(a);
      g.fillStyle = '#fff';
      g.fillRect(-124, -22, 248, 44);
      g.fillStyle = '#d0202f';
      g.fillRect(-124, -22, 62, 44);
      g.fillRect(62, -22, 62, 44);
      g.restore();
    }
  } else if (type === 'works') {
    poly(
      [
        [m, 14],
        [246, 232],
        [10, 232],
      ],
      '#c8102e',
    );
    poly(
      [
        [m, 58],
        [204, 208],
        [52, 208],
      ],
      '#fff',
    );
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(120, 112, 11, 0, TAU);
    g.fill();
    g.strokeStyle = '#111';
    g.lineWidth = 11;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(118, 126);
    g.lineTo(104, 160);
    g.lineTo(92, 196);
    g.moveTo(104, 160);
    g.lineTo(126, 196);
    g.moveTo(114, 134);
    g.lineTo(146, 150);
    g.lineTo(168, 190);
    g.stroke();
    poly(
      [
        [150, 200],
        [196, 200],
        [174, 172],
      ],
      '#111',
    );
  } else if (type === 'railwarn') {
    poly(
      [
        [m, 14],
        [246, 232],
        [10, 232],
      ],
      '#c8102e',
    );
    poly(
      [
        [m, 58],
        [204, 208],
        [52, 208],
      ],
      '#fff',
    );
    g.fillStyle = '#111';
    g.fillRect(92, 150, 78, 34);
    g.fillRect(100, 128, 30, 24);
    g.fillRect(150, 136, 12, 16);
    g.beginPath();
    g.arc(106, 190, 9, 0, TAU);
    g.arc(132, 190, 9, 0, TAU);
    g.arc(158, 190, 9, 0, TAU);
    g.fill();
  } else if (type === 'park') {
    g.fillStyle = '#fff';
    g.fillRect(28, 28, 200, 200);
    g.fillStyle = '#0a4ea3';
    g.fillRect(36, 36, 184, 184);
    g.fillStyle = '#fff';
    g.font = 'bold 150px Arial';
    g.fillText('P', m, m + 10);
  } else signExtra(type, g, m, poly, ring);
  return { canvas: c, big, plate, ratio: plateRatio(type) };
}

function signExtra(type, g, m, poly, ring) {
  const disc = (r, col) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(m, m, r, 0, TAU);
    g.fill();
  };
  const tri = () => {
    poly(
      [
        [m, 14],
        [246, 232],
        [10, 232],
      ],
      '#c8102e',
    );
    poly(
      [
        [m, 58],
        [204, 208],
        [52, 208],
      ],
      '#fff',
    );
  };
  const bikeIcon = (x, y, k, col) => {
    g.save();
    g.translate(x, y);
    g.scale(k, k);
    g.strokeStyle = col;
    g.lineWidth = 11;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(-50, 20, 36, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(50, 20, 36, 0, TAU);
    g.stroke();
    g.beginPath();
    g.moveTo(-50, 20);
    g.lineTo(-16, -36);
    g.lineTo(32, -36);
    g.lineTo(50, 20);
    g.moveTo(-16, -36);
    g.lineTo(4, 20);
    g.lineTo(-50, 20);
    g.moveTo(4, 20);
    g.lineTo(32, -36);
    g.moveTo(-24, -50);
    g.lineTo(-4, -50);
    g.moveTo(32, -36);
    g.lineTo(26, -58);
    g.lineTo(44, -60);
    g.stroke();
    g.restore();
  };
  const truck = (x, y, k) => {
    g.save();
    g.translate(x, y);
    g.scale(k, k);
    g.fillStyle = '#111';
    g.fillRect(-70, -40, 88, 62);
    g.fillRect(24, -18, 42, 40);
    g.beginPath();
    g.arc(-44, 30, 14, 0, TAU);
    g.arc(-4, 30, 14, 0, TAU);
    g.arc(46, 30, 14, 0, TAU);
    g.fill();
    g.restore();
  };
  const arrow = (x0, y0, x1, y1, w, col) => {
    const a = Math.atan2(y1 - y0, x1 - x0);
    const L = Math.hypot(x1 - x0, y1 - y0);
    g.save();
    g.translate(x0, y0);
    g.rotate(a);
    g.fillStyle = col;
    g.fillRect(0, -w / 2, L - w * 1.4, w);
    g.beginPath();
    g.moveTo(L, 0);
    g.lineTo(L - w * 1.9, -w * 1.5);
    g.lineTo(L - w * 1.9, w * 1.5);
    g.closePath();
    g.fill();
    g.restore();
  };
  const plateBg = () => {
    g.fillStyle = '#111';
    g.fillRect(6, 62, 244, 132);
    g.fillStyle = '#fff';
    g.fillRect(12, 68, 232, 120);
  };
  if (type === 'noentry') {
    disc(124, '#fff');
    disc(118, '#c8102e');
    g.fillStyle = '#fff';
    g.fillRect(40, 106, 176, 44);
  } else if (type === 'ow_r' || type === 'ow_l') {
    g.fillStyle = '#fff';
    g.fillRect(4, 78, 248, 100);
    g.fillStyle = '#0a4ea3';
    g.fillRect(9, 83, 238, 90);
    const r = type === 'ow_r';
    poly(
      r
        ? [
            [22, 104],
            [176, 104],
            [176, 90],
            [238, 128],
            [176, 166],
            [176, 152],
            [22, 152],
          ]
        : [
            [234, 104],
            [80, 104],
            [80, 90],
            [18, 128],
            [80, 166],
            [80, 152],
            [234, 152],
          ],
      '#fff',
    );
    g.fillStyle = '#111';
    g.font = 'bold 25px Arial';
    g.fillText('Einbahnstraße', r ? 104 : 152, 129);
  } else if (type === 'vorfahrt') {
    tri();
    g.fillStyle = '#111';
    g.fillRect(118, 96, 20, 104);
    poly(
      [
        [128, 74],
        [154, 112],
        [102, 112],
      ],
      '#111',
    );
    g.fillRect(84, 150, 88, 14);
  } else if (type === 'kinder') {
    tri();
    g.fillStyle = '#111';
    for (const [x, k] of [
      [108, 1],
      [150, 0.8],
    ]) {
      g.beginPath();
      g.arc(x, 200 - 86 * k, 10 * k, 0, TAU);
      g.fill();
      g.lineWidth = 10 * k;
      g.strokeStyle = '#111';
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, 200 - 72 * k);
      g.lineTo(x - 3, 200 - 36 * k);
      g.lineTo(x - 16 * k, 200);
      g.moveTo(x - 3, 200 - 36 * k);
      g.lineTo(x + 14 * k, 200);
      g.moveTo(x, 200 - 62 * k);
      g.lineTo(x + 22 * k, 200 - 48 * k);
      g.stroke();
    }
  } else if (type === 'vb' || type === 'vbend') {
    g.fillStyle = '#fff';
    g.fillRect(4, 44, 248, 168);
    g.fillStyle = '#0a4ea3';
    g.fillRect(10, 50, 236, 156);
    g.fillStyle = '#fff';
    poly(
      [
        [150, 96],
        [196, 64],
        [240, 96],
        [240, 150],
        [150, 150],
      ],
      '#fff',
    );
    g.fillStyle = '#0a4ea3';
    g.fillRect(186, 112, 20, 38);
    g.fillStyle = '#fff';
    g.fillRect(126, 160, 110, 22);
    g.fillRect(146, 144, 62, 18);
    g.beginPath();
    g.arc(150, 186, 9, 0, TAU);
    g.arc(212, 186, 9, 0, TAU);
    g.fill();
    for (const [x, k] of [
      [52, 1],
      [96, 0.62],
    ]) {
      g.beginPath();
      g.arc(x, 192 - 106 * k, 12 * k, 0, TAU);
      g.fill();
      g.lineWidth = 12 * k;
      g.strokeStyle = '#fff';
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, 192 - 88 * k);
      g.lineTo(x, 192 - 44 * k);
      g.lineTo(x - 14 * k, 192);
      g.moveTo(x, 192 - 44 * k);
      g.lineTo(x + 14 * k, 192);
      g.moveTo(x - 20 * k, 192 - 62 * k);
      g.lineTo(x + 20 * k, 192 - 62 * k);
      g.stroke();
    }
    if (type === 'vbend') {
      g.strokeStyle = '#c8102e';
      g.lineWidth = 14;
      g.beginPath();
      g.moveTo(18, 198);
      g.lineTo(238, 58);
      g.stroke();
    }
  } else if (type === 'sack') {
    g.fillStyle = '#fff';
    g.fillRect(28, 28, 200, 200);
    g.fillStyle = '#0a4ea3';
    g.fillRect(36, 36, 184, 184);
    g.fillStyle = '#fff';
    g.fillRect(112, 92, 32, 116);
    g.fillStyle = '#c8102e';
    g.fillRect(84, 60, 88, 34);
  } else if (type === 'gv208') {
    disc(124, '#c8102e');
    disc(98, '#fff');
    arrow(98, 66, 98, 196, 20, '#111');
    arrow(160, 196, 160, 66, 20, '#c8102e');
  } else if (type === 'gv308') {
    g.fillStyle = '#fff';
    g.fillRect(28, 28, 200, 200);
    g.fillStyle = '#0a4ea3';
    g.fillRect(36, 36, 184, 184);
    arrow(96, 78, 96, 196, 14, '#c8102e');
    arrow(156, 200, 156, 56, 24, '#fff');
  } else if (type === 'nostop' || type === 'nopark') {
    disc(124, '#c8102e');
    disc(96, '#0a4ea3');
    g.strokeStyle = '#c8102e';
    g.lineWidth = 26;
    g.beginPath();
    g.moveTo(56, 56);
    g.lineTo(200, 200);
    if (type === 'nostop') {
      g.moveTo(200, 56);
      g.lineTo(56, 200);
    }
    g.stroke();
  } else if (type === 'nolkw') {
    disc(124, '#c8102e');
    disc(98, '#fff');
    truck(m, m - 2, 1.05);
  } else if (type === 'noveh') {
    disc(124, '#c8102e');
    disc(98, '#fff');
  } else if (type === 'nokfz') {
    disc(124, '#c8102e');
    disc(98, '#fff');
    g.fillStyle = '#111';
    g.fillRect(60, 124, 136, 6);
    g.fillRect(92, 150, 72, 26);
    g.fillRect(104, 136, 48, 18);
    g.beginPath();
    g.arc(106, 98, 13, 0, TAU);
    g.arc(150, 98, 13, 0, TAU);
    g.fill();
    g.fillRect(104, 78, 46, 14);
    g.beginPath();
    g.arc(104, 180, 8, 0, TAU);
    g.arc(152, 180, 8, 0, TAU);
    g.fill();
  } else if (/^must(S|R|L|SR|SL)$/.test(type)) {
    disc(124, '#fff');
    disc(118, '#0a4ea3');
    const w = 24;
    if (type === 'mustS') arrow(m, 214, m, 42, w, '#fff');
    else if (type === 'mustR') arrow(50, m, 210, m, w, '#fff');
    else if (type === 'mustL') arrow(206, m, 46, m, w, '#fff');
    else {
      const r = type === 'mustSR';
      const x = r ? 104 : 152;
      arrow(x, 214, x, 42, w, '#fff');
      arrow(x, 146, r ? 216 : 40, 146, w, '#fff');
    }
  } else if (/^l\d+end$/.test(type)) {
    disc(124, '#222');
    disc(118, '#fff');
    g.fillStyle = '#9a9a9a';
    g.font = 'bold 118px Arial';
    g.fillText(type.slice(1, -3), m, m + 6);
    g.strokeStyle = '#222';
    g.lineWidth = 6;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.moveTo(60 + i * 11, 214);
      g.lineTo(196 + i * 11, 42);
      g.stroke();
    }
  } else if (type === 'fstr' || type === 'fstrend') {
    g.fillStyle = '#222';
    g.fillRect(30, 2, 196, 252);
    g.fillStyle = '#fff';
    g.fillRect(36, 8, 184, 240);
    g.fillStyle = '#0a4ea3';
    g.beginPath();
    g.arc(m, 96, 76, 0, TAU);
    g.fill();
    bikeIcon(m, 92, 0.62, '#fff');
    g.fillStyle = '#111';
    g.font = 'bold 27px Arial';
    g.fillText('Fahrrad-', m, 196);
    g.fillText('straße', m, 226);
    if (type === 'fstrend') {
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(36, 8, 184, 240);
      g.strokeStyle = '#333';
      g.lineWidth = 5;
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(52 + i * 9, 236);
        g.lineTo(196 + i * 9, 20);
        g.stroke();
      }
    }
  } else if (type === 'gp') {
    g.fillStyle = '#111';
    g.fillRect(40, 40, 176, 176);
    arrow(66, m, 196, m, 30, '#19c24a');
  } else if (type === 'uml') {
    g.fillStyle = '#111';
    g.fillRect(4, 78, 248, 100);
    g.fillStyle = '#f7d417';
    g.fillRect(9, 83, 238, 90);
    arrow(150, 150, 236, 150, 12, '#111');
    g.fillStyle = '#111';
    g.font = 'bold 34px Arial';
    g.fillText('Umleitung', 122, 112);
  } else if (/^abd[RLS]$/.test(type)) {
    g.fillStyle = '#fff';
    g.fillRect(4, 60, 248, 136);
    g.fillStyle = '#0a4ea3';
    g.fillRect(10, 66, 236, 124);
    g.fillStyle = '#fff';
    g.font = 'bold 31px Arial';
    const d = type[3];
    g.fillText('Autobahn', d === 'R' ? 100 : d === 'L' ? 157 : 128, d === 'S' ? 176 : 128);
    if (d === 'R')
      poly(
        [
          [190, 104],
          [214, 104],
          [214, 86],
          [244, 128],
          [214, 170],
          [214, 152],
          [190, 152],
        ],
        '#fff',
      );
    else if (d === 'L')
      poly(
        [
          [66, 104],
          [42, 104],
          [42, 86],
          [12, 128],
          [42, 170],
          [42, 152],
          [66, 152],
        ],
        '#fff',
      );
    else
      poly(
        [
          [136, 140],
          [136, 104],
          [120, 104],
          [150, 72],
          [180, 104],
          [164, 104],
          [164, 140],
        ],
        '#fff',
      );
  } else if (/^dir[RS]:/.test(type)) {
    g.fillStyle = '#111';
    g.fillRect(4, 60, 248, 136);
    g.fillStyle = '#f7d417';
    g.fillRect(10, 66, 236, 124);
    g.fillStyle = '#111';
    g.font = 'bold 40px Arial';
    g.fillText(type.slice(5), type[3] === 'R' ? 104 : 150, 128);
    if (type[3] === 'R')
      poly(
        [
          [190, 104],
          [214, 104],
          [214, 86],
          [244, 128],
          [214, 170],
          [214, 152],
          [190, 152],
        ],
        '#111',
      );
    else
      poly(
        [
          [46, 178],
          [46, 112],
          [30, 112],
          [58, 78],
          [86, 112],
          [70, 112],
          [70, 178],
        ],
        '#111',
      );
  } else if (type === 'rw240' || type === 'rw241') {
    disc(124, '#fff');
    disc(116, '#0a4ea3');
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    g.lineCap = 'round';
    const walker = (x, y, k) => {
      g.save();
      g.translate(x, y);
      g.scale(k, k);
      g.beginPath();
      g.arc(0, -46, 11, 0, TAU);
      g.fill();
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(0, -30);
      g.lineTo(-2, 6);
      g.lineTo(-18, 44);
      g.moveTo(-2, 6);
      g.lineTo(16, 44);
      g.moveTo(0, -24);
      g.lineTo(-20, 0);
      g.moveTo(0, -24);
      g.lineTo(18, -2);
      g.stroke();
      g.restore();
    };
    if (type === 'rw240') {
      walker(108, 84, 0.78);
      walker(150, 92, 0.6);
      g.fillRect(40, 124, 176, 8);
      bikeIcon(m, 178, 0.55, '#fff');
    } else {
      g.fillRect(124, 30, 8, 196);
      bikeIcon(78, m + 8, 0.42, '#fff');
      walker(166, m + 6, 0.8);
    }
  } else if (/^zz1002:/.test(type)) {
    const top = m * (1 - plateRatio(type));
    g.fillStyle = '#111';
    g.fillRect(2, top + 2, 2 * m - 4, 2 * (m - top) - 4);
    g.fillStyle = '#fff';
    g.fillRect(9, top + 9, 2 * m - 18, 2 * (m - top) - 18);
    g.strokeStyle = '#111';
    g.lineCap = 'butt';
    const code = type.slice(7);
    const D = { B: [0, 1], L: [-1, 0], S: [0, -1], R: [1, 0] };
    const arms = [];
    for (let i = 0; i < code.length; i += 2) arms.push({ d: D[code[i]], thick: code[i + 1] === '1' });
    arms.sort((a, b) => a.thick - b.thick);
    for (const { d, thick } of arms) {
      const reach = d[0] ? 92 : m - top - 26;
      g.lineWidth = thick ? 36 : 16;
      g.beginPath();
      g.moveTo(m - d[0] * (thick ? 18 : 0), m - d[1] * (thick ? 18 : 0));
      g.lineTo(m + d[0] * reach, m + d[1] * reach);
      g.stroke();
    }
  } else if (/^sn:/.test(type)) {
    const t = type.slice(3);
    g.fillStyle = '#fff';
    g.fillRect(4, 70, 248, 116);
    g.strokeStyle = '#111';
    g.lineWidth = 5;
    g.strokeRect(12, 78, 232, 100);
    g.fillStyle = '#111';
    const size = t.length > 15 ? 26 : t.length > 11 ? 31 : 36;
    g.font = 'bold ' + size + 'px Arial';
    const wide = g.measureText(t).width;
    if (wide <= 220) g.fillText(t, m, 130);
    else {
      g.font = 'bold ' + Math.max(20, Math.floor((size * 220) / wide)) + 'px Arial';
      const squeeze = Math.min(1, 220 / g.measureText(t).width);
      g.save();
      g.translate(m, 130);
      g.scale(squeeze, 1);
      g.fillText(t, 0, 0);
      g.restore();
    }
  } else if (/^hs:/.test(type)) {
    const [name, lines] = type.slice(3).split('|');
    g.fillStyle = '#fff';
    g.fillRect(4, 70, 248, 116);
    g.fillStyle = '#116c42';
    g.fillRect(4, lines ? 138 : 176, 248, lines ? 48 : 10);
    g.fillStyle = '#111';
    g.font = 'bold ' + (name.length > 15 ? 30 : 36) + 'px Arial';
    g.fillText(name, m, lines ? 105 : 124, 232);
    if (lines) {
      g.fillStyle = '#fff';
      g.font = 'bold 32px Arial';
      g.fillText(lines, m, 163, 232);
    }
  } else if (/^zz:/.test(type)) {
    plateBg();
    const lines = type.slice(3).split('|');
    g.fillStyle = '#111';
    lines.forEach((t, i) => {
      const y = lines.length === 1 ? 129 : 100 + i * 56;
      if (t === '@bike') {
        bikeIcon(84, y + 2, 0.36, '#111');
        g.font = 'bold 40px Arial';
        g.fillText('frei', 170, y);
      } else if (t === '@bike2') {
        bikeIcon(m, y, 0.34, '#111');
        arrow(80, y, 28, y, 9, '#111');
        arrow(176, y, 228, y, 9, '#111');
      } else if (t === '@lkw') truck(m, y + 2, 0.62);
      else if (t === '@wet') {
        g.font = 'bold 40px Arial';
        g.fillText('bei Nässe', m, y);
      } else {
        g.font = 'bold ' + (t.length > 11 ? 30 : t.length > 8 ? 36 : 44) + 'px Arial';
        g.fillText(t, m, y);
      }
    });
  }
}

function gravelTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const image = g.createImageData(size, size);
  const rng = mulberry32(364);
  for (let y = 0; y < size; y++) {
    const wave = Math.sin((y * TAU) / size) * 0.05 + Math.cos((y * TAU * 3) / size) * 0.035;
    for (let x = 0; x < size; x++) {
      const across = x / (size - 1);
      const stone = (rng() - 0.5) * 52 + (rng() < 0.06 ? 42 : 0);
      const luma = 115 + 19 * across + stone;
      const i = (y * size + x) * 4;
      image.data[i] = luma + 7;
      image.data[i + 1] = luma + 4;
      image.data[i + 2] = luma - 6;
      image.data[i + 3] = 245 * (1 - THREE.MathUtils.smoothstep(across + wave + 0.13 * rng(), 0.42, 0.98));
    }
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function gravelVerge(batch, edge, side) {
  const inside = edge.core.offset(side * (edge.hw - 0.03)).p;
  const outside = edge.core.offset(side * (edge.hw + 0.98)).p;
  const count = Math.min(inside.length, outside.length);
  for (let i = 0; i < count; i++) {
    const v = edge.core.cum[i] / 1.65;
    const a = batch.v(inside[i].x, -0.019, inside[i].z, 0, v);
    batch.v(outside[i].x, -0.028, outside[i].z, 1, v);
    if (i && side > 0) batch.quad(a - 2, a - 1, a + 1, a);
    if (i && side < 0) batch.quad(a - 1, a - 2, a, a + 1);
  }
}

export function buildWorld(scene) {
  const M = buildMap();
  const mappedPaint = M.info.city && !!realTown()?.markings;
  const lam = (color, o) => new THREE.MeshLambertMaterial(Object.assign({ color, side: THREE.DoubleSide }, o || {}));
  const mark = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const B = {
    asph: new Batch([]),
    zone: new Batch([]),
    ab: new Batch(),
    gravel: new Batch(),
    white: new Batch(),
    walk: new Batch(),
    kerb: new Batch(),
    kerbV: new Batch(),
    gutter: new Batch(),
    iron: new Batch(),
    red: new Batch(),
    green: new Batch(),
    bay: new Batch(),
    rail: new Batch(),
  };
  const signs = {};
  const poles = [];
  W3.poles = poles;
  W3.signLog = [];
  W3.signStats = { moved: 0, blocked: 0 };
  const B2 = { ballast: new Batch(), steel: new Batch() };
  W3.booms = [];
  W3.railLamps = new THREE.MeshBasicMaterial({ color: 0x3a0806 });
  const surf = (e) => (e.vb ? B.bay : e.zone ? B.zone : e.kind === 'ramp' ? B.ab : B.asph);
  const kerbJobs = [];
  const K = { walk: new Batch(), kerb: new Batch(), kerbV: new Batch(), bay: new Batch() };

  const profiles = roadProfiles(M);
  const batches = Object.values(B);
  const kerbs = Object.values(K);
  const reach = portalReach(M);
  const mask = new RoadMask();
  const nodeJobs = [];
  for (const edge of M.edgeList) {
    if (edge.lot) continue;
    const profile = profiles?.get(edge);
    const e = profile ? { ...edge, core: profileLine(edge, profile).slice(edge.trimA, edge.len - edge.trimB) } : edge;
    const edgeHeight = profile ? (x, z) => heightAt(profile, edge.poly.project(x, z).s) : null;
    if (profiles) for (const batch of batches) batch.height = edgeHeight;
    const kerbJob = (job) => kerbJobs.push([edgeHeight, job]);
    const core = e.core;
    const hw = e.hw;
    const bat = surf(e);
    if (e.kind === 'land' && !e.sw) {
      gravelVerge(B.gravel, e, -1);
      gravelVerge(B.gravel, e, 1);
    }
    edgeSurface(B, K, e, core, bat, kerbJob, () => {}, reach, mask);
    if (e.kind === 'ramp') {
      ribbon(B.white, core, -hw + 0.2, -hw + 0.38, 0.02);
      ribbon(B.white, core, hw - 0.38, hw - 0.2, 0.02);
      continue;
    }
    const bl = e.hw - e.bike;
    if (e.cs) centreStrip(e);
    paintRoadLines(B, e, core);
    if (mappedPaint) paintArrows(e, laneArrow);
    else if (e.turns && e.lanes) turnArrows(e);
    if (e.edgeLine) {
      ribbon(B.white, core, -hw + 0.2, -hw + 0.34, 0.02);
      ribbon(B.white, core, hw - 0.34, hw - 0.2, 0.02);
    }
    if (e.bike) {
      for (const [a, b] of besideCrossing(e, 0, core.len))
        for (const o of [bl, -bl]) ribbon(B.white, core.slice(a, b), o - 0.12, o + 0.12, 0.02);
      const k = Math.min(18, core.len / 3);
      ribbon(B.red, core.slice(core.len - k, core.len), bl + 0.14, hw - 0.1, 0.012);
      ribbon(B.red, core.slice(0, k), -hw + 0.1, -bl - 0.14, 0.012);
      ribbon(B.red, core.slice(0, 6), bl + 0.14, hw - 0.1, 0.012);
      ribbon(B.red, core.slice(core.len - 6, core.len), -hw + 0.1, -bl - 0.14, 0.012);
    }
    paintJunction(B, e, core);
    if (e.zebra != null) {
      const z = core.slice(e.zebra - e.trimA - 2, e.zebra - e.trimA + 2);
      for (let o = -hw + 0.3; o < hw - 0.5; o += 1) ribbon(B.white, z, o, o + 0.5, 0.02);
    }
    if (e.bus) {
      const sd = e.bus.side;
      const sl = core.slice(e.bus.s - e.trimA - 10, e.bus.s - e.trimA + 10);
      const o0 = sd * hw;
      const o1 = sd * (hw + 3.1);
      const o2 = sd * (hw + 3.1 + e.sw);
      ribbon(B.bay, sl, Math.min(o0, o1), Math.max(o0, o1), 0.14);
      ribbon(B.walk, sl, Math.min(o1, o2), Math.max(o1, o2), 0.145);
    }
    if (e.rail != null) {
      const p = e.poly.at(e.rail);
      const tr = new Poly([
        { x: p.x - p.dz * -700, z: p.z + p.dx * -700 },
        { x: p.x - p.dz * 700, z: p.z + p.dx * 700 },
      ]);
      ribbon(B2.ballast, tr, -1.9, 1.9, 0.004);
      ribbon(B2.steel, tr, -0.79, -0.69, 0.035);
      ribbon(B2.steel, tr, 0.69, 0.79, 0.035);
      for (const idx of [0, 1]) {
        const sA = idx === 0 ? e.rail - e.trimA : core.len - (e.rail - e.trimA);
        const sg = idx === 0 ? 1 : -1;
        const tx = p.dx * sg;
        const tz = p.dz * sg;
        ribbon(
          B.white,
          idx === 0 ? core.slice(sA - 5.2, sA - 4.7) : core.slice(core.len - sA + 4.7, core.len - sA + 5.2),
          sg > 0 ? 0.15 : -e.lw * wideOf(e) + 0.1,
          sg > 0 ? e.lw * wideOf(e) - 0.1 : -0.15,
          0.02,
        );
        const bx = p.x - tx * 4.6 - tz * (hw + 0.9);
        const bz = p.z - tz * 4.6 + tx * (hw + 0.9);
        const grp = new THREE.Group();
        grp.position.set(bx, 0, bz);
        grp.rotation.y = -Math.atan2(tz, tx);
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.25, 1.3, 0.25),
          new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }),
        );
        post.position.y = 0.65;
        grp.add(post);
        const pivot = new THREE.Group();
        pivot.position.set(0, 1.05, 0);
        grp.add(pivot);
        const boom = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, 0.1, 4.6),
          new THREE.MeshLambertMaterial({ color: 0xd8262e }),
        );
        boom.position.z = -2.3;
        pivot.add(boom);
        const wht = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.11, 0.7),
          new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }),
        );
        wht.position.z = -1.6;
        pivot.add(wht);
        const wh2 = wht.clone();
        wh2.position.z = -3.2;
        pivot.add(wh2);
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14), W3.railLamps);
        lamp.position.set(-0.14, 1.95, 0);
        lamp.rotation.y = -Math.PI / 2;
        grp.add(lamp);
        const lb = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.42, 0.36),
          new THREE.MeshLambertMaterial({ color: 0x1b1d20 }),
        );
        lb.position.set(0, 1.95, 0);
        grp.add(lb);
        const lp = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.08),
          new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }),
        );
        lp.position.set(0, 1.5, 0);
        grp.add(lp);
        scene.add(grp);
        W3.booms.push(pivot);
      }
    }
  }

  for (const n of M.nodeList) {
    if (n.type === 'portal' || n.type === 'rampend') continue;
    if (profiles) {
      const h = n.arms.some(({ e }) => profiles.has(e)) ? (x, z) => junctionHeight(n.arms, profiles, x, z) : null;
      for (const batch of batches) batch.height = h;
    }
    const height = profiles ? batches[0].height : null;
    const tree = junctionSurface(B, n, surf, mask, (job) => nodeJobs.push([height, job]));
    if (tree) W3.islandTree = tree;
  }
  for (const [height, job] of nodeJobs) {
    if (profiles) for (const batch of batches) batch.height = height;
    job();
  }

  if (profiles) for (const batch of batches) batch.height = null;
  if (!M.info.city) buildAutobahn(B);
  const SP = streetProps(M, { has: (t) => !PIC_ONLY.test(t) || !!SIGN_PICS[t], lampProps: LAMP_PROPS });
  W3.signStats = SP.stats;
  W3.realSigns = SP.real;
  for (const q of SP.signs) {
    const sg = signs[q.type] || (signs[q.type] = { art: signCanvas(q.type), q: [] });
    const tx = Math.cos(q.h);
    const tz = Math.sin(q.h);
    const rx = (-tz * q.w) / 2;
    const rz = (tx * q.w) / 2;
    const y = q.height + q.baseY;
    sg.q.push([q.x - rx, y - q.hh, q.z - rz, q.x + rx, q.z + rz, y + q.hh, tx * 0.03, tz * 0.03]);
    W3.signLog.push({ type: q.type, x: q.x, z: q.z, h: q.h, height: q.height, w: q.w, pole: q.pole, y: q.baseY });
  }
  poles.push(...SP.poles);
  buildSignals();

  const add = (b, mat, flat) => {
    if (b.n) {
      const m = b.mesh(mat, flat !== false);
      if (b.wear) {
        const colors = new Uint8Array(b.n * 3).fill(255);
        b.wear.forEach((value, vertex) => colors.fill(Math.round(value * 255), vertex * 3, vertex * 3 + 3));
        m.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
        mat.vertexColors = true;
        mat.userData.envWet = 1;
      }
      m.receiveShadow = true;
      scene.add(m);
      return m;
    }
  };
  const asphT = asphaltTexture();
  const grassT = grassTexture();
  grassT.repeat.set(1400, 560);
  const terrain = new THREE.PlaneGeometry(9000, 3600, 240, 96);
  const positions = terrain.getAttribute('position');
  const meadow = [];
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const east = positions.getX(vertex);
    const north = positions.getY(vertex);
    const moisture =
      0.5 + 0.25 * Math.sin(east / 83 + Math.sin(north / 119)) + 0.25 * Math.cos(north / 51 - east / 137);
    meadow.push(1.12 - moisture * 0.34, 0.98 - moisture * 0.12, 0.77 + moisture * 0.13);
  }
  terrain.setAttribute('color', new THREE.Float32BufferAttribute(meadow, 3));
  const ground = new THREE.Mesh(terrain, lam(0x788d57, { map: grassT, vertexColors: true }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(1300, -0.06, -200);
  ground.receiveShadow = true;
  if (!M.info.city) scene.add(ground);
  add(B.gravel, lam(0xffffff, { map: gravelTexture(), transparent: true, depthWrite: false }), false);
  for (const [kind, buffer, color] of [
    [0, B.asph, 0x45484e],
    [1, B.zone, 0x52555b],
    [2, B.ab, 0x3e4147],
  ]) {
    const material = lam(color, { map: asphT });
    material.userData.roadKind = kind;
    add(buffer, material);
  }
  const bayMat = lam(0x63666c, { map: asphT });
  const bikeMat = lam(0x9a4c3d, { map: asphT, ...mark });
  for (const material of [bayMat, bikeMat]) material.userData.envWet = 1;
  add(B.bay, bayMat);
  add(B.red, bikeMat);
  const paintMaterial = lam(0xe9e8e3, { ...mark, map: roadPaintTexture() });
  add(B.white, paintMaterial);
  const walkMat = lam(0xa6a29a, { map: pavingTexture() });
  const kerbMat = lam(0x9b9790);
  const kerbVMat = lam(0x7b7871);
  const gutterMat = lam(0x6d6a64, { map: pavingTexture(), ...mark });
  walkMat.userData.roadKind = 3;
  kerbMat.userData.roadKind = 4;
  kerbVMat.userData.roadKind = 4;
  gutterMat.userData.roadKind = 5;
  add(B.walk, walkMat);
  add(B.kerb, kerbMat, true);
  add(B.kerbV, kerbVMat, false);
  add(B.gutter, gutterMat, false);
  add(B.iron, lam(0x3a3e40), false);
  add(B.green, lam(0x5a7646, { map: grassT }));
  add(B2.ballast, lam(0x6b6259, Object.assign({ map: asphT }, mark)));
  const tram = realTown()?.tram;
  if (tram?.length) {
    for (const flat of tram) {
      const pts = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i], z: flat[i + 1] });
      if (pts.length < 2) continue;
      const track = new Poly(pts);
      ribbon(B2.steel, track, -0.75, -0.685, 0.016);
      ribbon(B2.steel, track, 0.685, 0.75, 0.016);
    }
  }
  add(B2.steel, lam(0xb9bec4, mark));
  W3.train = new THREE.Group();
  {
    const cm = new THREE.MeshLambertMaterial({ color: 0xc8202c });
    const gm = new THREE.MeshLambertMaterial({ color: 0x23272c });
    for (let i = -1; i <= 1; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(22, 3.2, 2.9), cm);
      c.position.set(i * 23, 2.2, 0);
      c.castShadow = true;
      W3.train.add(c);
      const w = new THREE.Mesh(new THREE.BoxGeometry(20, 0.9, 2.94), gm);
      w.position.set(i * 23, 2.7, 0);
      W3.train.add(w);
      const u = new THREE.Mesh(new THREE.BoxGeometry(21, 0.6, 2.4), gm);
      u.position.set(i * 23, 0.4, 0);
      W3.train.add(u);
    }
  }
  W3.train.visible = false;
  scene.add(W3.train);
  W3.lamps = poles.filter((p) => p.lamp != null).map((p) => ({ x: p.x, z: p.z, y: p.y, h: p.lamp }));
  if (LAMP_PROPS) poles.splice(0, poles.length, ...poles.filter((p) => p.lamp == null));
  {
    const heads = new Batch();
    for (const p of poles)
      if (p.lamp != null) {
        const c = Math.cos(p.lamp);
        const s2 = Math.sin(p.lamp);
        const x = p.x + c * 0.9;
        const z = p.z + s2 * 0.9;
        heads.quad(
          heads.v(x - s2 * 0.2 - c * 0.9, 7.5, z + c * 0.2 - s2 * 0.9),
          heads.v(x + s2 * 0.2 - c * 0.9, 7.5, z - c * 0.2 - s2 * 0.9),
          heads.v(x + s2 * 0.2 + c * 0.5, 7.42, z - c * 0.2 + s2 * 0.5),
          heads.v(x - s2 * 0.2 + c * 0.5, 7.42, z + c * 0.2 + s2 * 0.5),
        );
      }
    if (heads.n) scene.add(heads.mesh(lam(0x70757b), false));
  }
  add(B.rail, lam(0xaab0b6), false);
  {
    const names = Object.keys(signs);
    const packed = names.length > 128;
    const small = (t) => packed && /^(sn|hs):/.test(t);
    const cells = new Map();
    let height;
    let top;
    if (packed) {
      const big = names.filter((t) => !small(t));
      const plates = names.filter(small);
      top = Math.ceil(big.length / 8) * 256;
      big.forEach((t, k) => cells.set(t, [(k % 8) * 256 + 4, Math.floor(k / 8) * 256 + 4, 248, 248]));
      plates.forEach((t, k) => cells.set(t, [(k % 16) * 128 + 2, top + Math.floor(k / 16) * 64 + 2, 124, 60]));
      height = top + Math.ceil(plates.length / 16) * 64;
    } else {
      const rows = Math.max(1, Math.ceil(names.length / 8));
      height = (rows <= 4 ? 4 : rows <= 8 ? 8 : 16) * 256;
      top = height;
      names.forEach((t, k) => cells.set(t, [(k % 8) * 256 + 4, Math.floor(k / 8) * 256 + 4, 248, 248]));
    }
    const ac = document.createElement('canvas');
    ac.width = 2048;
    ac.height = height;
    const ag = ac.getContext('2d');
    const front = new Batch();
    const back = new Batch();
    names.forEach((t) => {
      const sg = signs[t];
      const [cx, cy, cw, ch] = cells.get(t);
      if (small(t)) {
        const S = sg.art.canvas.width;
        const sy = (S * (1 - sg.art.ratio)) / 2;
        ag.drawImage(sg.art.canvas, 0, sy, S, S * sg.art.ratio, cx, cy, cw, ch);
      } else ag.drawImage(sg.art.canvas, cx, cy, cw, ch);
      const u0 = cx / 2048;
      const u1 = (cx + cw) / 2048;
      const v1 = 1 - cy / ac.height;
      const v0 = 1 - (cy + ch) / ac.height;
      for (const q of sg.q) {
        const va = sg.art.plate && !small(t) ? (1 - sg.art.ratio) / 2 : 0;
        const w0 = v0 + (v1 - v0) * va;
        const w1 = v1 - (v1 - v0) * va;
        front.quad(
          front.v(q[0], q[1], q[2], u0, w0),
          front.v(q[3], q[1], q[4], u1, w0),
          front.v(q[3], q[5], q[4], u1, w1),
          front.v(q[0], q[5], q[2], u0, w1),
        );
        back.quad(
          back.v(q[3] + q[6], q[1], q[4] + q[7], u0, w0),
          back.v(q[0] + q[6], q[1], q[2] + q[7], u1, w0),
          back.v(q[0] + q[6], q[5], q[2] + q[7], u1, w1),
          back.v(q[3] + q[6], q[5], q[4] + q[7], u0, w1),
        );
      }
    });
    const tex = new THREE.CanvasTexture(ac);
    tex.anisotropy = 16;
    W3.signAtlas = ac;
    W3.signStats.real = names.filter((t) => signs[t].art.real).length;
    W3.signStats.kinds = names.length;
    W3.signAt = signFinder(names.map((t) => [t, signs[t].q[0]]));
    const bc = document.createElement('canvas');
    const half = packed ? 2 : 1;
    bc.width = ac.width / half;
    bc.height = ac.height / half;
    const bg = bc.getContext('2d');
    bg.drawImage(ac, 0, 0, bc.width, bc.height);
    bg.globalCompositeOperation = 'source-in';
    bg.fillStyle = '#8b9096';
    bg.fillRect(0, 0, bc.width, bc.height);
    bg.globalCompositeOperation = 'source-atop';
    for (let cy = 0; cy < top / half; cy += 256 / half) {
      bg.fillStyle = '#6f747a';
      bg.fillRect(0, cy + 96 / half, bc.width, 9 / half);
      bg.fillRect(0, cy + 150 / half, bc.width, 9 / half);
      bg.fillStyle = 'rgba(255,255,255,0.10)';
      bg.fillRect(0, cy + 4 / half, bc.width, 60 / half);
    }
    const btex = new THREE.CanvasTexture(bc);
    btex.anisotropy = 8;
    if (front.n) {
      scene.add(front.mesh(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.FrontSide }), false));
      scene.add(back.mesh(new THREE.MeshLambertMaterial({ map: btex, alphaTest: 0.5, side: THREE.FrontSide }), false));
    }
  }
  const poleM = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.04, 0.04, 1, 6).translate(0, 0.5, 0),
    new THREE.MeshLambertMaterial({ color: 0x8a8f96 }),
    poles.length,
  );
  const d = new THREE.Object3D();
  poles.forEach((p, i) => {
    d.position.set(p.x, p.y || 0, p.z);
    d.scale.set(p.r || 1, p.h, p.r || 1);
    d.updateMatrix();
    poleM.setMatrixAt(i, d.matrix);
  });
  poleM.name = 'signPoles';
  W3.cityPoles = M.info.big ? poleM : null;
  scene.add(poleM);
  if (!M.info.city) buildScenery(scene);
  else if (realTown()) buildPlaces(scene, realTown(), walkMat.map);
  for (const [height, job] of kerbJobs) {
    if (profiles) for (const batch of kerbs) batch.height = height;
    job();
  }
  add(K.bay, bayMat);
  add(K.walk, walkMat);
  add(K.kerb, kerbMat);
  add(K.kerbV, kerbVMat, false);

  function laneArrow(x, z, fx, fz, kind) {
    roadGlyph(B.white, x, z, fx, fz, kind);
  }
  function turnArrows(e) {
    e.lanes.forEach((list, idx) => {
      const spec = e.turns[idx];
      if (!spec || spec.length !== list.length || spec.every((t) => t === 'S')) return;
      list.forEach((ln, k) => {
        for (const d of [6, 24, 48]) {
          if (d > ln.len - 8 || (d === 48 && ln.len < 90)) continue;
          const p = ln.at(ln.len - d);
          laneArrow(p.x, p.z, p.dx, p.dz, spec[k]);
        }
      });
    });
  }
  function centreStrip(e) {
    const core = e.core;
    const L = core.len;
    const c2 = e.cs / 2;
    const y = 0.02;
    const z0 = [null, null];
    for (const idx of [0, 1]) {
      const tl = e.tl[idx];
      const sg = idx === 0 ? 1 : -1;
      const o = sg * c2;
      const S = (a, b2) => (idx === 0 ? core.slice(L - b2, L - a) : core.slice(a, b2));
      if (!tl) {
        ribbon(B.white, core.slice(idx === 0 ? L / 2 : 0, idx === 0 ? L : L / 2), o - 0.06, o + 0.06, y);
        z0[idx] = 0;
        continue;
      }
      const T = tl.len + tl.taper;
      z0[idx] = T;
      ribbon(B.white, S(0.8, Math.min(20, tl.len)), o - 0.06, o + 0.06, y);
      dashes(B.white, S(Math.min(20, tl.len), T), o, 0.12, y, 1.5, 1.5);
      ribbon(B.white, S(T, L / 2), o - 0.06, o + 0.06, y);
      ribbon(B.white, S(0.8, T), -o - 0.06, -o + 0.06, y);
      const n = idx === 0 ? e.nb : e.na;
      const right = (n.connMap[e.id] || []).some((c) => c.turn === 'right' && !c.bike);
      for (const d of [5, 21]) {
        if (mappedPaint) break;
        if (d > tl.len - 4) continue;
        const p = core.at(idx === 0 ? L - d - 5 : d + 5);
        const fx = p.dx * sg;
        const fz = p.dz * sg;
        laneArrow(p.x, p.z, fx, fz, 'L');
        const through = e.nl ? e.nl[idx] : 1;
        for (let k = 0; k < through; k++) {
          const w = c2 + e.lw / 2 + e.lw * (wideOf(e) - through + k);
          laneArrow(p.x - fz * w, p.z + fx * w, fx, fz, right && k === through - 1 ? 'SR' : 'S');
        }
      }
      const c = (n.connMap[e.id] || []).find((q) => q.appr);
      if (c) dashes(B.white, c.poly, -1.55, 0.12, y, 0.7, 0.9, 1, c.poly.len - 1);
    }
    const zb = e.zebra != null ? e.zebra - e.trimA : null;
    for (let q = z0[1] + 1; q < L - z0[0] - 2; q += 2.4) {
      if (zb != null && Math.abs(q + 0.8 - zb) < 8.5) continue;
      const a = core.at(q);
      const b2 = core.at(q + 1.6);
      const w = c2 - 0.12;
      const bt = B.white;
      bt.quad(
        bt.v(a.x + a.dz * w, y, a.z - a.dx * w),
        bt.v(a.x + a.dx * 0.3 + a.dz * w, y, a.z + a.dz * 0.3 - a.dx * w),
        bt.v(b2.x + b2.dx * 0.3 - b2.dz * w, y, b2.z + b2.dz * 0.3 + b2.dx * w),
        bt.v(b2.x - b2.dz * w, y, b2.z + b2.dx * w),
      );
    }
    for (const [a, b2] of e.isl) {
      const sl = core.slice(a - e.trimA, b2 - e.trimA);
      ribbon(B.kerb, sl, -c2 + 0.25, c2 - 0.25, 0.14);
      wallStrip(B.kerbV, sl, -c2 + 0.25, 0, 0.14);
      wallStrip(B.kerbV, sl, c2 - 0.25, 0, 0.14);
      ribbon(B.walk, sl.slice(0.3, sl.len - 0.3), -c2 + 0.45, c2 - 0.45, 0.145);
    }
  }
  function buildSignals() {
    const grp = new THREE.Group();
    grp.name = 'signals_instanced';
    grp.userData.instanced = true;
    W3.sigs = [];
    const box = new THREE.BoxGeometry(0.28, 0.95, 0.36);
    const lampG = new THREE.CircleGeometry(0.133, 16);
    const bracketG = new THREE.BoxGeometry(0.085, 0.085, 1);
    const dark = new THREE.MeshLambertMaterial({ color: 0x1b1d20 });
    const ash = new THREE.Shape();
    [
      [0.1, 0.035],
      [-0.02, 0.035],
      [-0.02, 0.09],
      [-0.115, 0],
      [-0.02, -0.09],
      [-0.02, -0.035],
      [0.1, -0.035],
    ].forEach((q, i) => (i ? ash.lineTo(q[0], q[1]) : ash.moveTo(q[0], q[1])));
    const arrowG = new THREE.ShapeGeometry(ash);
    const ashR = new THREE.Shape();
    [
      [-0.1, 0.035],
      [0.02, 0.035],
      [0.02, 0.09],
      [0.115, 0],
      [0.02, -0.09],
      [0.02, -0.035],
      [-0.1, -0.035],
    ].forEach((q, i) => (i ? ashR.lineTo(q[0], q[1]) : ashR.moveTo(q[0], q[1])));
    const arrowR = new THREE.ShapeGeometry(ashR);
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const total = { box: 0, bracket: 0, round: 0, left: 0, right: 0 };
    const headObj = new THREE.Object3D();
    const partObj = new THREE.Object3D();
    const mat4 = new THREE.Matrix4();
    const initCol = new THREE.Color(0x101419);
    const buckets = () => ({ A: [], B: [], C: [], R: [], I: [] });
    for (const L of SP.lights) {
      const n = L.n;
      const slots = buckets();
      const S = {
        n,
        slots,
        prev: { A: '', B: '', C: '', R: '', I: '' },
        left: L.left,
        right: (n.rarr || [])[0] || null,
        parts: { box: [], bracket: [], round: [], left: [], right: [] },
        first: null,
      };
      W3.sigs.push(S);
      for (const q of L.heads) {
        headObj.position.set(q.x, q.y, q.z);
        headObj.rotation.set(0, -q.h, 0);
        headObj.scale.set(1, 1, 1);
        headObj.updateMatrix();
        if (q.bracket) {
          partObj.position.set(0, q.hgt, q.bracket / 2);
          partObj.rotation.set(0, 0, 0);
          partObj.scale.set(1, 1, Math.abs(q.bracket));
          partObj.updateMatrix();
          S.parts.bracket.push(mat4.multiplyMatrices(headObj.matrix, partObj.matrix).clone());
        }
        partObj.position.set(0, q.hgt, q.bracket);
        partObj.rotation.set(0, 0, 0);
        partObj.scale.set(1, 1, 1);
        partObj.updateMatrix();
        S.parts.box.push(mat4.multiplyMatrices(headObj.matrix, partObj.matrix).clone());
        const kind = q.arrow === 'right' ? 'right' : q.arrow ? 'left' : 'round';
        const list = S.parts[kind];
        const base = list.length;
        const sc = q.arrow ? 1.3 : 1;
        for (let i = 0; i < 3; i++) {
          partObj.position.set(-0.145, q.hgt + 0.3 - i * 0.3, q.bracket);
          partObj.rotation.set(0, -Math.PI / 2, 0);
          partObj.scale.set(sc, sc, sc);
          partObj.updateMatrix();
          list.push(mat4.multiplyMatrices(headObj.matrix, partObj.matrix).clone());
        }
        slots[q.m].push({ kind, base });
      }
      for (const kind in total) total[kind] += S.parts[kind].length;
    }
    const batch = (geo, mat, n, name, coloured) => {
      if (!n) return null;
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.name = name;
      if (coloured) for (let i = 0; i < n; i++) im.setColorAt(i, initCol);
      im.count = 0;
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      grp.add(im);
      return im;
    };
    W3.sigLenses = {
      box: batch(box, dark, total.box, 'sigBox', false),
      bracket: batch(bracketG, dark, total.bracket, 'sigBracket', false),
      round: batch(lampG, lensMat, total.round, 'sigRound', true),
      left: batch(arrowG, lensMat, total.left, 'sigArrowL', true),
      right: batch(arrowR, lensMat, total.right, 'sigArrowR', true),
    };
    W3.sigAt = null;
    W3.sigGroup = grp;
    scene.add(grp);
  }
}

const SIG_RED_ON = new THREE.Color(0xff3429);
const SIG_RED_OFF = new THREE.Color(0x241719);
const SIG_YEL_ON = new THREE.Color(0xffc21a);
const SIG_YEL_OFF = new THREE.Color(0x211e15);
const SIG_GRN_ON = new THREE.Color(0x2cff84);
const SIG_GRN_OFF = new THREE.Color(0x10251e);

const SIGNAL_REPACK = 40;
export function packSignals(sigs, meshes, at, reach) {
  const limit = (reach + SIGNAL_REPACK) ** 2;
  const count = {};
  for (const kind in meshes) count[kind] = 0;
  for (const S of sigs) {
    if (at && (S.n.x - at.x) ** 2 + (S.n.z - at.z) ** 2 > limit) {
      S.first = null;
      continue;
    }
    S.first = {};
    for (const g in S.prev) S.prev[g] = '';
    for (const kind in meshes) {
      S.first[kind] = count[kind];
      for (const m of S.parts[kind]) meshes[kind].setMatrixAt(count[kind]++, m);
    }
  }
  for (const kind in meshes) {
    const mesh = meshes[kind];
    if (!mesh) continue;
    mesh.count = count[kind];
    mesh.visible = count[kind] > 0;
    noteInstanceBounds(mesh);
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count[kind] * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

export function updateSignals(t, at = null, reach = Infinity) {
  const rc = railClosed();
  const down = rc < 0 ? 0 : clamp((rc - 2.5) / 3, 0, 1);
  for (const b of W3.booms) b.rotation.x = (1 - down) * 1.35;
  W3.railLamps.color.setHex(rc >= 0 && (t * 2) % 1 < 0.6 ? 0xff2a1f : 0x3a0806);
  W3.train.visible = TR.train.on;
  W3.train.position.set(TR.train.x, 0, TR.train.z);
  const lenses = W3.sigLenses;
  if (!lenses) return;
  if (!W3.sigAt || (at && (W3.sigAt.x - at.x) ** 2 + (W3.sigAt.z - at.z) ** 2 > SIGNAL_REPACK ** 2)) {
    packSignals(W3.sigs, lenses, at, reach);
    W3.sigAt = at ? { x: at.x, z: at.z } : { x: 0, z: 0 };
  }
  const dirty = { round: false, left: false, right: false };
  for (const S of W3.sigs) {
    if (!S.first) continue;
    for (const g of ['A', 'B', 'C', 'R', 'I']) {
      if ((g === 'R' && !S.right) || (g === 'I' && !S.n.pairIn)) continue;
      const list = S.slots[g];
      if (!list || !list.length) continue;
      const n = S.n;
      const st =
        g === 'A'
          ? sigState(
              n,
              n.groups[0].find((id) => id !== n.pairIn),
              t,
              'straight',
            )
          : g === 'B'
            ? sigState(n, S.left || n.groups[0][0], t, 'left')
            : g === 'R'
              ? sigState(n, S.right, t, 'right')
              : g === 'I'
                ? sigState(n, n.pairIn, t, 'straight')
                : sigState(n, '-', t);
      if (S.prev[g] === st) continue;
      S.prev[g] = st;
      const cR = st === 'r' || st === 'ry' ? SIG_RED_ON : SIG_RED_OFF;
      const cY = st === 'y' || st === 'ry' ? SIG_YEL_ON : SIG_YEL_OFF;
      const cG = st === 'g' ? SIG_GRN_ON : SIG_GRN_OFF;
      for (const { kind, base } of list) {
        const mesh = lenses[kind];
        if (!mesh) continue;
        const at0 = S.first[kind] + base;
        mesh.setColorAt(at0, cR);
        mesh.setColorAt(at0 + 1, cY);
        mesh.setColorAt(at0 + 2, cG);
        dirty[kind] = true;
      }
    }
  }
  for (const kind of ['round', 'left', 'right']) {
    const colours = dirty[kind] && lenses[kind]?.instanceColor;
    if (!colours) continue;
    colours.clearUpdateRanges();
    colours.addUpdateRange(0, lenses[kind].count * 3);
    colours.needsUpdate = true;
  }
}

function buildAutobahn(B) {
  const y = 0.001;
  const b = B.ab;
  const w = B.white;
  const x0 = CW.s0;
  const x1 = CW.s1;
  rectXZ(b, x0, x1, CW.dMedE, CW.dOuterE, y);
  rectXZ(b, x0, x1, 2 * CW.dMed - CW.dOuterE, 2 * CW.dMed - CW.dMedE, y);
  rectXZ(B.green, x0, x1, 2 * CW.dMed - CW.dMedE, CW.dMedE, 0.03);
  const zA = -686.3;
  const [a0, a1] = CW.accel;
  const [d0, d1] = CW.decel;
  const T = CW.taper;
  rectXZ(b, a0 - 60, a1, CW.dOuterE, zA, y);
  b.idx.push(b.v(a1, y, CW.dOuterE), b.v(a1, y, zA), b.v(a1 + T, y, CW.dOuterE));
  rectXZ(b, d0, d1 + 60, CW.dOuterE, zA, y);
  b.idx.push(b.v(d0, y, CW.dOuterE), b.v(d0 - T, y, CW.dOuterE), b.v(d0, y, zA));
  const line = (xa, xb, z, wd) => rectXZ(w, xa, xb, z - wd / 2, z + wd / 2, 0.02);
  const dash = (xa, xb, z, wd, on, gap) => {
    for (let x = xa; x < xb; x += on + gap) line(x, Math.min(x + on, xb), z, wd);
  };
  for (const m of [1, -1]) {
    const f = (z) => (m > 0 ? z : 2 * CW.dMed - z);
    line(x0, x1, f(CW.dMedE + 0.3), 0.2);
    dash(x0, x1, f(CW.dLaneSep), 0.15, 6, 12);
    if (m > 0) {
      line(x0, a0, CW.dEdgeE, 0.25);
      dash(a0, a1 + T * 0.6, CW.dEdgeE, 0.3, 3, 3);
      line(a1 + T * 0.6, d0 - T * 0.6, CW.dEdgeE, 0.25);
      dash(d0 - T * 0.6, d1, CW.dEdgeE, 0.3, 3, 3);
      line(d1, x1, CW.dEdgeE, 0.25);
      line(a0, a1, zA + 0.35, 0.15);
      line(d0, d1, zA + 0.35, 0.15);
    } else line(x0, x1, f(CW.dEdgeE), 0.25);
  }
  const rail = (xa, xb, z) => {
    const r = B.rail;
    const h0 = 0.45;
    const h1 = 0.78;
    const t = 0.08;
    r.quad(r.v(xa, h0, z - t), r.v(xb, h0, z - t), r.v(xb, h1, z - t), r.v(xa, h1, z - t));
    r.quad(r.v(xb, h0, z + t), r.v(xa, h0, z + t), r.v(xa, h1, z + t), r.v(xb, h1, z + t));
    r.quad(r.v(xa, h1, z - t), r.v(xb, h1, z - t), r.v(xb, h1, z + t), r.v(xa, h1, z + t));
    for (let x = xa; x < xb; x += 8) {
      r.quad(r.v(x, 0, z - 0.05), r.v(x + 0.1, 0, z - 0.05), r.v(x + 0.1, h0, z - 0.05), r.v(x, h0, z - 0.05));
      r.quad(r.v(x + 0.1, 0, z + 0.05), r.v(x, 0, z + 0.05), r.v(x, h0, z + 0.05), r.v(x + 0.1, h0, z + 0.05));
    }
  };
  rail(x0, x1, CW.dMed - 0.9);
  rail(x0, x1, CW.dMed + 0.9);
  rail(x0, x1, 2 * CW.dMed - CW.dOuterE - 0.6);
  rail(x0, a0 - 70, CW.dOuterE + 0.6);
  rail(a1 + T + 5, d0 - T - 5, CW.dOuterE + 0.6);
  rail(d1 + 75, x1, CW.dOuterE + 0.6);
}

export const MG = { cockpit: null, carPaint: null, carGlass: null, tr: null };
export function loadModels(done, onItem) {
  const L = new GLTFLoader();
  const buf = (b64) => {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  };
  const rgb = (g) => {
    const c = g.attributes.color;
    if (c) {
      const a = c.array;
      const k = a instanceof Uint16Array ? 1 / 65535 : a instanceof Uint8Array ? 1 / 255 : 1;
      const f = new Float32Array(c.count * 3);
      for (let i = 0; i < c.count; i++) for (let j = 0; j < 3; j++) f[i * 3 + j] = a[i * c.itemSize + j] * k;
      g.setAttribute('color', new THREE.BufferAttribute(f, 3));
    }
    return g;
  };
  const glb = (data, use) => (fin) =>
    L.parse(
      buf(data),
      '',
      (g) => {
        use(g);
        fin();
      },
      () => fin(),
    );
  const jobs = [
    ...Object.keys(SIGN_IMG).map((k) => ({ size: SIGN_IMG[k].length, run: (fin) => loadSignImage(k, fin) })),
    {
      size: MODELS.cockpit.length,
      run: glb(MODELS.cockpit, (g) => {
        MG.cockpit = g.scene;
      }),
    },
    {
      size: MODELS.car.length,
      run: glb(MODELS.car, (g) => {
        g.scene.traverse((o) => {
          if (o.isMesh) {
            if (/Glass/.test(o.material.name)) MG.carGlass = o.geometry;
            else MG.carPaint = o.geometry;
          }
        });
        if (!MG.carGlass) MG.carPaint = null;
      }),
    },
    ...Object.keys(MODELS_TRAFFIC).map((k) => ({
      size: MODELS_TRAFFIC[k].length,
      run: glb(MODELS_TRAFFIC[k], (g) => {
        const m = {};
        g.scene.traverse((o) => {
          if (o.isMesh) m[o.name] = rgb(o.geometry);
        });
        (MG.tr = MG.tr || {})[k] = m;
      }),
    })),
  ];
  const town = realTown();
  if (town && REAL_BUILDINGS[town.id] && !MAP.city)
    jobs.push({
      size: 400000,
      run: (fin) =>
        REAL_BUILDINGS[town.id]()
          .then((m) => {
            W3.lod2 = m.BUILDINGS;
          })
          .catch(() => {})
          .finally(fin),
    });
  const total = jobs.reduce((sum, job) => sum + job.size, 0);
  let left = jobs.length;
  let loaded = 0;
  const finisher = (job) => {
    let called = false;
    return () => {
      if (called) return;
      called = true;
      loaded += job.size;
      if (onItem) onItem(loaded, total);
      if (--left === 0) done();
    };
  };
  const start = (first) => {
    const t0 = performance.now();
    let i = first;
    while (i < jobs.length && performance.now() - t0 < 12) {
      const fin = finisher(jobs[i++]);
      try {
        jobs[i - 1].run(fin);
      } catch (e) {
        fin();
      }
    }
    if (i < jobs.length) setTimeout(() => start(i), 0);
  };
  start(0);
}
export const VR = { max: 340, d: null, col: null };
function carShape(pts, depth) {
  const sh = new THREE.Shape();
  pts.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}
function vehInitBox(scene) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const L = (o) => new THREE.MeshLambertMaterial(o || {});
  const shiny = (o) => new THREE.MeshPhongMaterial(Object.assign({ shininess: 70, specular: 0x4a4a4a }, o));
  if (MG.carPaint && SIM.opt.blenderCars) {
    VR.body = new THREE.InstancedMesh(MG.carPaint, shiny({ vertexColors: true }), VR.max);
    VR.glass = new THREE.InstancedMesh(
      MG.carGlass,
      shiny({ color: 0x141c22, shininess: 140, specular: 0x9fb0c0 }),
      VR.max,
    );
    VR.roof = new THREE.InstancedMesh(new THREE.BufferGeometry(), L(), VR.max);
  } else {
    VR.body = new THREE.InstancedMesh(
      carShape(
        [
          [-0.5, 0.34],
          [0.5, 0.34],
          [0.5, 0.6],
          [0.47, 0.74],
          [0.2, 0.87],
          [-0.4, 0.93],
          [-0.49, 0.86],
          [-0.5, 0.7],
        ],
        1,
      ),
      L(),
      VR.max,
    );
    VR.glass = new THREE.InstancedMesh(
      carShape(
        [
          [0.2, 0.86],
          [0.02, 1.33],
          [-0.27, 1.37],
          [-0.44, 0.93],
        ],
        0.88,
      ),
      L({ color: 0x1b2329 }),
      VR.max,
    );
    VR.roof = new THREE.InstancedMesh(
      carShape(
        [
          [0.035, 1.325],
          [0.02, 1.39],
          [-0.27, 1.43],
          [-0.3, 1.365],
        ],
        0.84,
      ),
      L(),
      VR.max,
    );
  }
  VR.box = new THREE.InstancedMesh(box, L(), VR.max * 3);
  VR.lamp = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), VR.max * 8);
  VR.wheel = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2),
    L({ color: 0x15171a }),
    VR.max * 6,
  );
  VR.list = [VR.body, VR.glass, VR.roof, VR.box, VR.lamp, VR.wheel];
  VR.d = new THREE.Object3D();
  VR.col = new THREE.Color(0xffffff);
  for (const m of VR.list) {
    m.frustumCulled = false;
    m.castShadow = m !== VR.lamp;
    scene.add(m);
    if (m !== VR.glass && m !== VR.wheel) for (let i = 0; i < m.count; i++) m.setColorAt(i, VR.col);
  }
}
function vehicleHeight(v, profiles, x, z) {
  if (!profiles) return 0;
  if (v.conn?.node) return junctionHeight(v.conn.node.arms, profiles, x, z);
  const e = v.ab ? CW.edgeAt?.(v.s) : v.e || v.heightEdge;
  const profile = profiles.get(e);
  return profile ? heightAt(profile, e.poly.project(x, z).s) : 0;
}
function vehiclePitch(v, profiles, y, { x, z, h }) {
  if (!y) return 0;
  const c = Math.cos(h) * 1.5;
  const s = Math.sin(h) * 1.5;
  return Math.atan2(vehicleHeight(v, profiles, x + c, z + s) - vehicleHeight(v, profiles, x - c, z - s), 3);
}

function vehSyncBox(clock, lead, hero) {
  const time = clock + lead;
  let shown;
  const profiles = roadProfiles(MAP);
  let baseY = 0;
  let pitch = 0;
  const d = VR.d;
  const col = VR.col;
  const n = { body: 0, box: 0, lamp: 0, wheel: 0 };
  const blink = (time * 1.5) % 1 < 0.5;
  const part = (mesh, i, v, ox, oy, oz, sx, sy, sz, hex) => {
    const c = Math.cos(shown.h);
    const s = Math.sin(shown.h);
    const lx = ox * Math.cos(pitch) - oy * Math.sin(pitch);
    const ly = ox * Math.sin(pitch) + oy * Math.cos(pitch);
    d.position.set(shown.x + c * lx - s * oz, ly + baseY, shown.z + s * lx + c * oz);
    d.rotation.set(0, -shown.h, pitch);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (hex != null) mesh.setColorAt(i, col.setHex(hex));
  };
  const wheels = (v, xs, r, w) => {
    for (const x of xs)
      for (const sd of [1, -1])
        part(VR.wheel, n.wheel++, v, x, r, sd * (v.wid / 2 - w / 2 - (v.type === 'car' ? 0.015 : 0)), r * 2, r * 2, w);
  };
  const one = (v) => {
    shown = trafficPose(v, clock, lead);
    baseY = vehicleHeight(v, profiles, shown.x, shown.z);
    pitch = vehiclePitch(v, profiles, baseY, shown);
    if (n.body >= VR.max || n.box >= VR.max * 3 - 8 || n.lamp >= VR.max * 8 - 10 || n.wheel >= VR.max * 6 - 8) return;
    const L = v.len;
    const Wd = v.wid;
    if (v.type === 'car') {
      part(VR.body, n.body, v, 0, 0, 0, L, 1, Wd, v.color);
      part(VR.glass, n.body, v, 0, 0, 0, L, 1, Wd);
      part(VR.roof, n.body, v, 0, 0, 0, L, 1, Wd, v.color);
      n.body++;
      wheels(v, [L * 0.31, -L * 0.3], 0.32, 0.22);
    } else if (v.type === 'truck') {
      part(VR.box, n.box++, v, -1.3, 2.15, 0, 9.2, 2.7, Wd, v.color);
      part(VR.box, n.box++, v, 4.6, 1.75, 0, 2.3, 2.5, Wd * 0.97, 0xe9e9e9);
      part(VR.box, n.box++, v, 5.3, 2.3, 0, 0.92, 0.9, Wd * 0.9, 0x1b2329);
      wheels(v, [4.5, -2.6, -3.9], 0.5, 0.32);
    } else if (v.type === 'bus') {
      part(VR.box, n.box++, v, 0, 1.75, 0, L, 2.7, Wd, v.color);
      part(VR.box, n.box++, v, 0, 2.1, 0, L * 0.94, 1.0, Wd * 1.01, 0x1b2329);
      part(VR.box, n.box++, v, L / 2 - 0.02, 2.85, 0, 0.1, 0.35, 1.5, 0x15171a);
      wheels(v, [L * 0.3, -L * 0.28], 0.5, 0.3);
    } else if (v.type === 'barrier') {
      const a = v.cross ? v.wid : v.len;
      const k = Math.max(2, Math.round(a / 0.55));
      for (let i = 0; i < k; i++) {
        const o = ((i + 0.5) / k) * a - a / 2;
        if (v.cross) part(VR.box, n.box++, v, 0, 0.85, o, 0.06, 0.26, a / k, i % 2 ? 0xf2f2f2 : 0xd8262e);
        else part(VR.box, n.box++, v, o, 0.85, 0, a / k, 0.26, 0.06, i % 2 ? 0xf2f2f2 : 0xd8262e);
      }
      part(VR.box, n.box++, v, 0, 0.36, 0, v.cross ? 0.08 : 0.5, 0.72, v.cross ? 0.5 : 0.08, 0x8a8f96);
      part(VR.lamp, n.lamp++, v, 0, 1.06, 0, 0.12, 0.12, 0.12, blink ? 0xffb400 : 0x6a4500);
    } else if (v.type === 'digger') {
      part(VR.box, n.box++, v, 0, 0.55, 0, 3.4, 0.7, Wd, 0x2a2c30);
      part(VR.box, n.box++, v, -0.3, 1.5, 0, 2.2, 1.3, Wd * 0.9, 0xf0b400);
      part(VR.box, n.box++, v, 0.5, 2.0, -0.35, 1.0, 1.1, 0.9, 0x1b2329);
      part(VR.box, n.box++, v, 2.0, 2.3, 0.4, 2.6, 0.28, 0.28, 0xf0b400);
    } else if (v.type === 'heap') {
      part(VR.box, n.box++, v, 0, 0.3, 0, L, 0.6, Wd, 0x8a6f4d);
      part(VR.box, n.box++, v, 0.2, 0.75, 0, L * 0.6, 0.4, Wd * 0.6, 0x7a6243);
    } else if (v.type === 'bike') {
      part(VR.box, n.box++, v, 0, 0.6, 0, 1.0, 0.06, 0.05, 0x222222);
      part(VR.box, n.box++, v, -0.12, 1.2, 0, 0.3, 0.72, 0.42, v.color);
      part(VR.box, n.box++, v, -0.1, 1.7, 0, 0.23, 0.24, 0.23, 0xe0b090);
      for (const x of [0.55, -0.55]) part(VR.wheel, n.wheel++, v, x, 0.34, 0, 0.68, 0.68, 0.05);
    } else {
      const k = v.child ? 0.68 : 1;
      const sw = Math.sin(time * 9 + v.id) * 0.18 * (v.v > 0.3 ? 1 : 0);
      part(VR.box, n.box++, v, 0, 1.08 * k, 0, 0.26, 0.66 * k, 0.44 * k, v.color);
      part(VR.box, n.box++, v, sw, 0.38 * k, 0.1 * k, 0.16, 0.76 * k, 0.15, 0x2c3440);
      part(VR.box, n.box++, v, -sw, 0.38 * k, -0.1 * k, 0.16, 0.76 * k, 0.15, 0x2c3440);
      part(VR.lamp, n.lamp++, v, 0, 1.56 * k, 0, 0.23, 0.25, 0.23, 0xdcae8c);
    }
    if (v.type === 'car' || v.type === 'truck' || v.type === 'bus') {
      const hy = v.type === 'car' ? 0.62 : 0.95;
      const ty = v.type === 'car' ? 0.8 : 1.05;
      const fx = v.type === 'truck' ? 5.76 : L / 2;
      const haz = v.haz && blink;
      for (const sd of [1, -1]) {
        const car = v.type === 'car';
        const lz = sd * Wd * (car ? 0.29 : 0.34);
        const lx = car ? 0.03 : 0;
        part(VR.lamp, n.lamp++, v, fx - lx, hy, lz, 0.06, 0.11, car ? 0.3 : 0.34, v.parked ? 0x9a978c : 0xfff2d0);
        part(VR.lamp, n.lamp++, v, -L / 2 + lx, ty, lz, 0.06, 0.12, car ? 0.3 : 0.36, v.brake ? 0xff2a1a : 0x7a100a);
        const on = (v.ind === sd && blink) || haz ? 0xe08a00 : 0x523400;
        const iz = sd * Wd * (car ? 0.415 : 0.47);
        const ix = car ? 0.07 : 0.02;
        part(VR.lamp, n.lamp++, v, fx - ix, hy, iz, 0.09, 0.1, 0.1, on);
        part(VR.lamp, n.lamp++, v, -L / 2 + ix, ty, iz, 0.09, 0.1, 0.1, on);
      }
    }
  };
  if (hero) one(hero);
  for (const v of TR.veh) one(v);
  for (const v of TR.ab) one(v);
  for (const v of TR.parked) one(v);
  for (const v of TR.peds) one(v);
  VR.body.count = VR.glass.count = VR.roof.count = n.body;
  VR.box.count = n.box;
  VR.lamp.count = n.lamp;
  VR.wheel.count = n.wheel;
  for (const m of VR.list) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}

const BIG_WHEELS2 = 110 * 110;
const VEH_LOD2 = 58 * 58;
export function vehInit(scene, patch = null, studio = false, gpu = null) {
  if (!MG.tr || !MG.tr.hatch) {
    vehInitBox(scene);
    return;
  }
  VR.tr = true;
  VR.meta = MODELS_TRAFFIC_META;
  VR.parts = {};
  VR.fleet = null;
  VR.plates = null;
  VR.list = [];
  VR.polBlue = VR.meta.police ? VR.meta.police.lamps.filter((l) => l[0] === 'blue') : null;
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      color: new THREE.Color(0.86, 0.86, 0.86),
      roughness: 0.4,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.3,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.04,
      metalness: 0.5,
      envMapIntensity: 1.8,
    }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.7 }),
  };
  const cap = (k) =>
    /^wheel$/.test(k)
      ? VR.max * 4
      : /^(hatch|estate|suv|van|vanp)(_lo)?$/.test(k)
        ? VR.max
        : /^(leg|arm)$/.test(k)
          ? 260
          : /^(thigh|shin)$/.test(k)
            ? 160
            : /^wheelT$/.test(k)
              ? 420
              : 90;
  const shadow = (k, p) =>
    p === 'paint' || (/^wheel|^(bus|cab|box|digger|heap|barrier|barrierS|bike)$/.test(k) && p === 'trim');
  const add = (k, geo, mat, paint, n, sh) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.userData = { n: 0, cap: n };
    m.frustumCulled = k.startsWith('fleet_');
    m.name = k;
    m.count = 0;
    m.castShadow = !!sh;
    m.receiveShadow = !!sh;
    if (paint) {
      VR.col.setHex(0xffffff);
      for (let i = 0; i < n; i++) m.setColorAt(i, VR.col);
    }
    (VR.parts[k] = VR.parts[k] || []).push({ m, paint });
    VR.list.push(m);
    scene.add(m);
    return m;
  };
  VR.d = new THREE.Object3D();
  VR.col = new THREE.Color(0xffffff);
  for (const k in MG.tr)
    for (const p of ['paint', 'glass', 'trim'])
      if (MG.tr[k][p]) add(k, MG.tr[k][p], mats[p], p === 'paint', cap(k), shadow(k, p));
  if (MAP.info?.city) {
    peopleMeshes(add);
    cycleMeshes(add);

    const fleet = (VR.fleet = {});
    if (patch)
      VR.fleetReady = import('./close-detail.js')
        .then(({ trafficDetail }) => trafficDetail(add, patch, fleet))
        .then((plates) => {
          VR.plates = plates;
          scene.add(plates.mesh);
        });
  }
  if ((MAP.info?.city || studio) && MG.tr.bus) transitDetails(add);
  const sign = (k, w, h, d, bg, fg, txt, font) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = fg;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, 128, 34);
    const geo = new THREE.BoxGeometry(d, h, w);
    const uv = geo.attributes.uv;
    for (let i = 8; i < uv.count; i++) uv.setXY(i, 0.01, 0.02);
    add(k, geo, new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c) }), false, 40);
  };
  sign('schoolPlate', 0.525, 0.118, 0.018, '#e8eef3', '#0a1422', 'OF  GL  7', 'bold 47px Arial');
  sign('taxisign', 0.5, 0.13, 0.16, '#f4d23c', '#111111', 'TAXI', 'bold 46px Arial');
  sign('fsign', 0.86, 0.17, 0.2, '#ffffff', '#1d3f8f', 'FAHRSCHULE', 'bold 38px Arial');
  if (VR.meta.bus && VR.meta.bus.ad) {
    const A = VR.meta.bus.ad;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#f3ead2';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#6b3a1c';
    g.fillRect(0, 196, 512, 60);
    g.fillStyle = '#e8891c';
    g.beginPath();
    g.arc(92, 100, 46, 0, 7);
    g.fill();
    g.strokeStyle = '#e8891c';
    g.lineWidth = 9;
    g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      g.beginPath();
      g.moveTo(92 + Math.cos(a) * 58, 100 + Math.sin(a) * 58);
      g.lineTo(92 + Math.cos(a) * 74, 100 + Math.sin(a) * 74);
      g.stroke();
    }
    g.fillStyle = '#6b3a1c';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = 'bold 50px Georgia';
    g.fillText('Sonnenkorn', 180, 78);
    g.font = '30px Georgia';
    g.fillText('Bäckerei · Café', 182, 136);
    g.fillStyle = '#f3ead2';
    g.font = 'bold 24px Arial';
    g.textAlign = 'center';
    g.fillText('Jeden Morgen ofenfrisch · Marktgasse 4', 256, 227, 480);
    const geo = new THREE.BoxGeometry(0.012, A[3], A[2]);
    const uv = geo.attributes.uv;
    for (let i = 8; i < uv.count; i++) uv.setXY(i, 0.01, 0.02);
    const tx = new THREE.CanvasTexture(c);
    tx.anisotropy = 4;
    add('busad', geo, new THREE.MeshLambertMaterial({ map: tx }), false, 8);
  }
  const tint = (geo, f) => {
    const q = geo.attributes.position;
    const a = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) {
      const k = f ? f(q.getX(i), q.getY(i), q.getZ(i)) : 1;
      a[i * 3] = a[i * 3 + 1] = a[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return geo;
  };
  add(
    'ball',
    tint(new THREE.SphereGeometry(1, 16, 10), (x, y, z) => (x * y * z > 0.02 ? 1 : x * y * z < -0.02 ? 0.22 : 0.6)),
    mats.paint,
    true,
    6,
    true,
  );
  const dark = new THREE.MeshLambertMaterial({ color: 0x0b0c0d });
  const trap = [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [-0.42, 1],
  ];
  add('door', tint(new THREE.BoxGeometry(1, 1, 0.035).translate(-0.5, 0.5, -0.0175)), mats.paint, true, 12, true);
  add(
    'door',
    new THREE.BoxGeometry(0.94, 0.9, 0.03).translate(-0.5, 0.5, 0.014),
    new THREE.MeshLambertMaterial({ color: 0x2a2c30 }),
    false,
    12,
  );
  add('doorw', tint(carShape(trap, 0.03).translate(0, 0, -0.016)), mats.paint, true, 12);
  add(
    'doorw',
    carShape(
      trap.map((q) => [-0.61 + (q[0] + 0.61) * 0.8, 0.44 + (q[1] - 0.5) * 0.8]),
      0.04,
    ).translate(0, 0, -0.016),
    new THREE.MeshPhongMaterial({ color: 0x1a2127, shininess: 90, specular: 0x7c8a96 }),
    false,
    12,
  );
  add('doorhole', new THREE.BoxGeometry(1, 1, 0.012).translate(-0.5, 0.5, 0), dark, false, 12);
  {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.16, 'rgba(255,255,255,0.8)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const geo = gpu
      ? new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1))
      : new THREE.BufferGeometry();
    const Attr = gpu ? THREE.InstancedBufferAttribute : THREE.BufferAttribute;
    for (const k of gpu ? ['glareAt', 'glareColor'] : ['position', 'color'])
      geo.setAttribute(k, new Attr(new Float32Array(72), 3));
    if (MAP.info?.city) {
      const contact = new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(c),
        color: 0x101521,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      });
      add('contact', new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), contact, false, 420, false);
    }
    VR.flash = gpu
      ? new THREE.Mesh(geo, gpu.vehicleGlare())
      : new THREE.Points(
          geo,
          new THREE.PointsMaterial({
            map: new THREE.CanvasTexture(c),
            size: 2.1,
            sizeAttenuation: true,
            vertexColors: true,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
          }),
        );
    VR.flash.frustumCulled = false;
    VR.flash.renderOrder = 5;
    VR.flash.userData.envSkip = true;
    VR.flash.visible = false;
    scene.add(VR.flash);
  }
  VR.lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), VR.max * 16);
  VR.lamp.frustumCulled = false;
  scene.add(VR.lamp);
  for (let i = 0; i < VR.lamp.count; i++) VR.lamp.setColorAt(i, VR.col);
}
function vehHash(v, salt) {
  const s = Math.sin((v.id || v.x * 7.13 + v.z * 3.71) * 12.9898 + salt * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
export function vehStyle(v) {
  const r = vehHash(v, 1);
  let k = 'hatch';
  let c = v.color;
  let sign = null;
  if (v.siren && !v.police) {
    k = 'rtw';
    c = 0xffffff;
    v._s = 0.9;
  } else if (v.van) k = 'dvan';
  else if (v.sty != null) k = ['hatch', 'estate', 'suv', 'van', 'vanp', 'police'][v.sty];
  else if (r < 0.34) k = 'hatch';
  else if (r < 0.58) k = 'estate';
  else if (r < 0.79) k = 'suv';
  else if (r < 0.9) {
    k = vehHash(v, 2) < 0.5 ? 'vanp' : 'van';
    const q = vehHash(v, 3);
    c = q < 0.45 ? 0xf2f2f2 : q < 0.7 && k === 'vanp' ? 0xf0c000 : c;
  } else if (r < 0.935) {
    k = 'estate';
    c = 0xe9e3c8;
    sign = 'taxisign';
  } else if (r < 0.965) {
    k = 'hatch';
    if (!v.ab && !v.parked) sign = 'fsign';
  } else if (r < 0.98 && !v.parked) {
    k = 'police';
    c = 0xffffff;
  }
  v._k = k;
  v._klo = ['rtw', 'dvan', 'police', 'vanp'].includes(k) ? k : k + '_lo';
  v._c = c;
  v._clo = c;
  v._sign = sign;
}
export function vehSync(clock, eye = P, visible = null, hero = null, lead = 0, crowd = null) {
  const time = clock + lead;
  if (!VR.tr) {
    vehSyncBox(clock, lead, hero);
    return;
  }
  const profiles = roadProfiles(MAP);
  let baseY = 0;
  let pitch = 0;
  let lean = null;
  let shown;
  const d = VR.d;
  const col = VR.col;
  const M = VR.meta;
  const blink = (time * 1.5) % 1 < 0.5;
  const px = eye.x;
  const pz = eye.z;
  const dt = Math.min(0.1, Math.max(0, time - (VR.t == null ? time : VR.t)));
  VR.t = time;
  for (const m of VR.list) m.userData.n = 0;
  let nl = 0;
  let nf = 0;
  const lmax = VR.lamp.instanceMatrix.count;
  const flash = VR.flash.geometry;
  const FP = flash.attributes.glareAt || flash.attributes.position;
  const FC = flash.attributes.glareColor || flash.attributes.color;
  const dim = SIM.env && (SIM.env.dark || SIM.env.rain || SIM.env.fog);
  const set = (ox, oy, oz, sx, sy, sz, ry, rz, tilt, roll, up) => {
    const c = Math.cos(shown.h);
    const s = Math.sin(shown.h);
    const oy2 = roll ? oy * Math.cos(roll) + oz * Math.sin(roll) : oy;
    const oz2 = roll ? oz * Math.cos(roll) - oy * Math.sin(roll) : oz;
    const lx = ox * Math.cos(tilt) - oy2 * Math.sin(tilt);
    const ly = ox * Math.sin(tilt) + oy2 * Math.cos(tilt);
    const turned = Math.cos(ry || 0);
    d.position.set(shown.x + c * lx - s * oz2, ly + up, shown.z + s * lx + c * oz2);
    d.rotation.set(-roll * turned, -shown.h + (ry || 0), (rz || 0) + turned * tilt, 'YZX');
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    return d.matrix;
  };
  const place = (v, ox, oy, oz, sx, sy, sz, ry, rz) =>
    set(ox, oy, oz, sx, sy, sz, ry, rz, pitch + lean.pitch, lean.roll, baseY + lean.heave);
  const onRoad = (v, ox, oy, oz, sx, sy, sz, ry, rz) => set(ox, oy, oz, sx, sy, sz, ry, rz, pitch, 0, baseY);
  const fill = (parts, mx, hex) => {
    for (const p of parts) {
      const m = p.m;
      const i = m.userData.n;
      if (i >= m.userData.cap) continue;
      m.setMatrixAt(i, mx);
      if (p.paint) m.setColorAt(i, col.setHex(hex == null ? 0xffffff : hex));
      m.userData.n++;
    }
  };
  const put = (k, v, ox, oy, oz, sx, sy, sz, hex, ry, rz) => {
    const parts = VR.parts[k];
    if (parts) fill(parts, place(v, ox, oy, oz, sx, sy, sz, ry, rz), hex);
  };
  const putOnRoad = (k, v, ox, oy, oz, sx, sy, sz, hex, ry, rz) => {
    const parts = VR.parts[k];
    if (parts) fill(parts, onRoad(v, ox, oy, oz, sx, sy, sz, ry, rz), hex);
  };
  const vehBlink = (v) => {
    const active = v.ind || v.haz ? (v.haz ? 2 : v.ind) : 0;
    if (!active) {
      v._indKey = 0;
      return false;
    }
    if (v._indKey !== active) {
      v._indKey = active;
      v._indAt = time;
    }
    return ((time - v._indAt) * 1.5) % 1 < 0.52;
  };
  const lampHex = (role, v, sd) => {
    if (role === 'head') return v.parked ? 0x8f8c82 : 0xfff2d0;
    if (role === 'tail') return v.brake ? 0xff2a1a : 0x7a100a;
    if (role === 'cbl') return v.brake ? 0xff3322 : 0x2c0907;
    if (role === 'indF' || role === 'indR' || role === 'indS') {
      const lit = (v.ind === sd || v.haz) && vehBlink(v);
      return lit ? 0xe08a00 : role === 'indS' ? 0x30220c : 0x523400;
    }
    if (role === 'mark') return 0xc88400;
    if (role === 'disp') return 0xffb52a;
    if (role === 'beacon') return blink ? 0xffb400 : 0x6a4500;
    if (!v.siren) return 0x1c2f7a;
    const t = (time * 2.4) % 1;
    const q = (t * 2) % 1;
    return (sd >= 0 ? t < 0.5 : t >= 0.5) && (q < 0.34 || (q > 0.5 && q < 0.84)) ? 0x6aa2ff : 0x14235c;
  };
  const FLEET_SIDE_IND = [
    ['indS', 0.56, 1.03, -0.92, 0.08, 0.018, 0.022],
    ['indS', 0.56, 1.03, 0.92, 0.08, 0.018, 0.022],
  ];
  const lamps = (v, list, ry, sc) => {
    if (!list) return;
    const k = sc || 1;
    for (const l of list) {
      if (nl >= lmax) return;
      const z = ry ? -l[1] * k : l[3] * k;
      const x = ry ? l[3] * k : l[1] * k;
      VR.lamp.setMatrixAt(
        nl,
        place(
          v,
          x,
          l[2] * k,
          z,
          (ry ? l[6] : l[4]) * k,
          l[5] * k,
          (ry ? l[4] : l[6]) * k,
          ry ? 0 : l[7],
          ry ? 0 : l[8],
        ),
      );
      const hex = lampHex(l[0], v, Math.sign(l[3]));
      VR.lamp.setColorAt(nl++, col.setHex(hex));
      if (nf < 24) {
        const e = d.matrix.elements;
        const g = hex === 0x6aa2ff ? (l[4] > 0.1 ? 1 : 0.55) : 0;
        if (g) {
          FP.setXYZ(nf, e[12], e[13] + 0.03, e[14]);
          FC.setXYZ(nf++, 0.04 * g, 0.24 * g, 1.5 * g);
        } else if (l[0] === 'head' && dim && v._k === 'rtw') {
          FP.setXYZ(nf, e[12], e[13], e[14]);
          FC.setXYZ(nf++, 0.5, 0.47, 0.4);
        }
      }
    }
  };
  const wheels = (v, list, k, s, ws) => {
    if (!list) return;
    s = s || 1;
    ws = ws || 1;
    for (const w of list) {
      const fl = w[2] < 0;
      putOnRoad(k, v, w[0] * s, w[1] * s, w[2] * s, ws, ws, ws, null, fl ? Math.PI : 0, fl ? v._wr : -v._wr);
    }
  };

  const one = (v, sidewalk = false) => {
    const lift = sidewalk ? WALK_Y : 0;
    const dist2 = (v.x - px) ** 2 + (v.z - pz) ** 2;
    if (visible && !visible(v, vehicleHeight(v, profiles, v.x, v.z) + lift, dist2)) return;
    shown = trafficPose(v, clock, lead);
    baseY = vehicleHeight(v, profiles, shown.x, shown.z) + lift;
    pitch = sidewalk ? 0 : vehiclePitch(v, profiles, baseY, shown);
    if (v.onPavement && VR.parts.contact) baseY += WALK_Y;
    lean = v === hero ? ownLean(P.ride.body, lead, false) : trafficLean(v, clock, lead, dist2);
    if (v.type === 'bus' && v.lo0 > v.lane) baseY += 0.14 * ((v.lo - v.lane) / (v.lo0 - v.lane));
    const far = dist2 > VEH_LOD2;
    if (VR.parts.contact && dist2 < 90 * 90) {
      if (v.type === 'car') putOnRoad('contact', v, 0, 0.031, 0, 6.6, 1, 3.2);
      else if (v.type === 'ped') putOnRoad('contact', v, 0, 0.02, 0, 1.34, 1, 0.82);
    }
    if (v.type === 'car' || v.type === 'truck' || v.type === 'bus')
      v._wr = ((v._wr || 0) + (v.v * dt) / (v.type === 'car' ? 0.32 : 0.5)) % (Math.PI * 2);
    if (v.type === 'car') {
      if (!v._k) vehStyle(v);
      const styleHash = Math.floor(vehHash(v, 11) * 6);
      const model =
        v._k === 'hatch' && (v.parked ? styleHash === 0 : v.id % 3 === 0)
          ? 'gt'
          : v._k === 'estate' && (v.parked ? styleHash % 2 === 1 : v.id % 2)
            ? 'sedan'
            : v._k;
      const detail = VR.fleet?.[model] || VR.fleet?.[v._k];
      if (detail && !v._sign && !v.siren && !v._s && v.len === 4.3) {
        const { bodies, axles, lamps: signals } = detail;
        v._tailAt = detail.tailAt;
        if (v === hero) {
          put('fsign', v, -0.22, 1.605, 0, 1, 1, 1);
          put('schoolPlate', v, -2.135, 0.79, 0, 1, 1, 1);
          for (const [x, , z] of axles) putOnRoad('contact', v, x, 0.033, z, 1.3, 1, 0.73);
        }
        v._fleetLevel = fleetLevel(v._fleetLevel, dist2);
        const { paint, head, tail, wheel } = bodies[v._fleetLevel];
        if (paint.userData.n >= paint.userData.cap) return;
        const slot = paint.userData.n++;
        paint.setMatrixAt(slot, place(v, 0, 0, 0, 1, 1, 1));
        paint.setColorAt(slot, col.setHex(v._c ?? 0xffffff));
        head.setColorAt(slot, col.setHex(v.parked ? 0x85898e : dim ? 0xfff7df : 0xe6edf3));
        tail.setColorAt(slot, col.setHex(v.brake ? 0xff281b : dim && !v.parked ? 0xc41008 : 0x720c0a));
        const a = (v._tread = ((v._tread || 0) + (v.v * dt) / axles[0][1]) % (Math.PI * 2));
        if (v._fleetLevel < 2 && v !== hero) {
          v._plate ??= Math.floor(vehHash(v, 21) * PLATES);
          VR.plates.put(place(v, 0, 0, 0, 1, 1, 1), model in VR.fleet ? model : v._k, v._plate, eye);
        }
        if (wheel)
          for (const [x, y, z] of axles) {
            putOnRoad(wheel, v, x, y, z, 1, 1, 1, null, z > 0 ? Math.PI : 0, z > 0 ? a : -a);
          }
        if (v.ind || v.haz) {
          lamps(v, signals);
          lamps(v, FLEET_SIDE_IND);
        }
        if (v.door > 0) {
          const open = -Math.min(1, v.door) * 1.15;
          put('door', v, 0.93, 0.28, -0.87, 1.08, 0.61, 1, v._c, open);
          put('doorw', v, 0.93, 0.89, -0.82, 1.08, 0.44, 1, v._c, open);
        }
        return;
      }
      const m = M[v._k] || M.hatch;
      const s = v._s || 1;
      const big = v._klo === v._k;
      put(far ? v._klo : v._k, v, 0, 0, 0, s, s, s, far ? v._clo : v._c);
      if (!far || (big && dist2 < BIG_WHEELS2)) wheels(v, m.wheels, 'wheel', s, big ? (s * m.r) / 0.316 : 1);
      if (far && !big) {
        lamps(v, (M[v._klo] || m).lamps, 0, s);
        if (v._k === 'police' && VR.polBlue) lamps(v, VR.polBlue, 0, s);
      } else lamps(v, m.lamps, 0, s);
      if (v.door > 0 && m.door && !far) {
        const D = m.door;
        const len = (D[0] - D[1]) * s;
        const h = (D[3] - D[2]) * s;
        const a = -Math.min(1, v.door) * 1.15;
        const z = -D[5] * s;
        put('doorhole', v, D[0] * s, D[2] * s, z - 0.004, len, h, 1);
        put('door', v, D[0] * s, D[2] * s, z, len, h, 1, v._c, a);
        put('doorw', v, D[0] * s, D[3] * s, z + 0.05 * s, len, (D[4] - D[3]) * s, 1, v._c, a);
      }
      if (v === hero && m.roof) put('fsign', v, m.roof[0], m.roof[1] + 0.08, 0, 1, 1, 1);
      if (v._sign && !far) put(v._sign, v, m.roof[0], m.roof[1] + (v._sign === 'fsign' ? 0.08 : 0.06), 0, 1, 1, 1);
    } else if (v.type === 'truck') {
      if (v._cc == null)
        v._cc = [0xe9e9e9, 0xf2f2f2, 0x9c1f1f, 0x23406e, 0x2a2b2e, 0xc8ccd0][Math.floor(vehHash(v, 4) * 6)];
      put('cab', v, 0, 0, 0, 1, 1, 1, v._cc);
      put('box', v, 0, 0, 0, 1, 1, 1, v.color);
      wheels(v, M.cab.wheels, 'wheelT');
      wheels(v, M.box.wheels, 'wheelT');
      lamps(v, M.cab.lamps);
      lamps(v, M.box.lamps);
    } else if (v.type === 'bus') {
      const cityBus = VR.parts.busFittings;
      put('bus', v, 0, 0, 0, 1, 1, 1, cityBus ? 0xf0f0ec : v.color);
      if (cityBus && dist2 < 85 ** 2) {
        put('busFittings', v, 0, 0, 0, 1, 1, 1);
        put('busDisplay', v, 0, 0, 0, 1, 1, 1);
        const open = v.st === 'stop' && v.haz ? clamp(Math.max(v.doorT || 0, Math.min(v.hazT, 13 - v.hazT)), 0, 1) : 0;
        for (const sign of [-1, 1]) put('busDoor', v, 4.8 + sign * (0.275 + open * 0.51), 1.48, 1.36, 1, 1, 1);
        if (VR.parts.contact) putOnRoad('contact', v, 0, 0.03, 0, 15, 1, 4.1);
      }
      wheels(v, M.bus.wheels, 'wheelT');
      lamps(v, M.bus.lamps);
      if (M.bus.ad) put('busad', v, M.bus.ad[0], M.bus.ad[1], 0, 1, 1, 1);
    } else if (v.type === 'barrier') {
      if (v.cross) {
        put('barrierS', v, 0, 0, 0, 1, 1, 1, null, Math.PI / 2);
        lamps(v, M.barrierS.lamps, 1);
      } else {
        put('barrier', v, 0, 0, 0, v.len / 2.3, 1, 1);
        lamps(v, M.barrier.lamps);
      }
    } else if (v.type === 'digger') {
      put('digger', v, 0, 0, 0, 1, 1, 1);
      lamps(v, M.digger.lamps);
    } else if (v.type === 'heap') put('heap', v, 0, 0, 0, v.len / 3.4, 1, v.wid / 1.8);
    else if (v.type === 'bike') {
      if (v._fc == null) {
        v._fc = [0x2a3d55, 0x1b1c1e, 0x7a1f24, 0xc9ccd0, 0x3d5a40, 0xe2e2e2][Math.floor(vehHash(v, 5) * 6)];
        v._tc = [0x2c3440, 0x3b4a66, 0x1e1f22, 0x5a5d63][Math.floor(vehHash(v, 6) * 4)];
      }
      v._cr = ((v._cr || vehHash(v, 7) * 6) + ((v.v * dt) / 0.34) * 0.42) % (Math.PI * 2);
      v._cw = ((v._cw || 0) + (v.v * dt) / 0.34) % (Math.PI * 2);
      if (drawRider(v, baseY, time, dist2, v._cr / (Math.PI * 2), shown)) {
        put('cycleFrame', v, 0, 0, 0, 1, 1, 1, v._fc);
        put('cycleGear', v, 0, 0, 0, 1, 1, 1);
        for (const x of [-0.53, 0.53]) put('cycleWheel', v, x, 0.34, 0, 1, 1, 1, null, 0, -v._cw);
        put('cyclePedals', v, CRANK.x, CRANK.y, 0, 1, 1, 1, null, 0, -v._cr);
        return;
      }
      put('bike', v, 0, 0, 0, 1, 1, 1, v._fc);
      put('rider', v, 0, 0, 0, 1, 1, 1, v.color);
      const hx = -0.24;
      const hy = 0.99;
      const L1 = 0.45;
      const L2 = 0.47;
      for (const sd of [1, -1]) {
        const a = v._cr + (sd > 0 ? 0 : Math.PI);
        const fx = -0.05 + Math.cos(a) * 0.17;
        const fy = 0.3 + Math.sin(a) * 0.17;
        const dx = fx - hx;
        const dy = fy - hy;
        const dd = Math.min(L1 + L2 - 0.002, Math.max(0.2, Math.hypot(dx, dy)));
        const b = Math.acos((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd));
        const t = Math.atan2(dy, dx) + b;
        const kx = hx + Math.cos(t) * L1;
        const ky = hy + Math.sin(t) * L1;
        put('thigh', v, hx, hy, sd * 0.1, 1, 1, 1, v._tc, 0, Math.atan2(kx - hx, -(ky - hy)));
        put('shin', v, kx, ky, sd * 0.1, 1, 1, 1, v._tc, 0, Math.atan2(fx - kx, -(fy - ky)));
      }
    } else if (v.type === 'ball' || v.ball) {
      const r = Math.max(0.11, (v.len || 0.24) * 0.55);
      if (v._bx != null) v._roll = ((v._roll || 0) + Math.hypot(v.x - v._bx, v.z - v._bz) / r) % (Math.PI * 2);
      v._bx = v.x;
      v._bz = v.z;
      put('ball', v, 0, r, 0, r, r, r, v.color == null ? 0xd83a2a : v.color, 0, -(v._roll || 0));
    } else {
      if (!v._pk) {
        v._pk = ['pedA', 'pedB', 'pedC', 'pedD'][Math.floor(vehHash(v, 8) * 4)];
        v._tc = [0x3b4a66, 0x2c3440, 0x1e1f22, 0x5a5d63, 0xa8987c, 0x4a3b30][Math.floor(vehHash(v, 9) * 6)];
      }
      const k = v.child ? 0.68 : 1;
      if (VR.parts.coat) {
        if (!v.child && drawAdult(v, baseY, time, dist2)) return;
        articulate(v, put, time);
        return;
      }
      const sw = Math.sin(time * (v.child ? 12 : 8.5) + (v.id || 0)) * 0.42 * (v.v > 0.3 ? 1 : 0);
      put(v._pk, v, 0, 0, 0, k, k, k, v.color);
      for (const sd of [1, -1]) {
        put('leg', v, 0, 0.885 * k, sd * 0.088 * k, k, k, k, v._tc, 0, sd * sw);
        put('arm', v, 0, 1.415 * k, sd * 0.235 * k, k, k, k, v.color, 0, -sd * sw * 0.75);
      }
    }
  };
  crowdStart();
  VR.plates?.start();
  if (hero) one(hero);
  for (const v of TR.veh) one(v);
  for (const v of TR.ab) one(v);
  for (const v of TR.parked) one(v);
  for (const v of TR.peds) one(v);
  if (MAP.info?.city) {
    const sidewalk = (v) => one(v, true);
    if (TR.bus && (TR.bus.x - px) ** 2 + (TR.bus.z - pz) ** 2 < 95 ** 2) busPassengers(TR.bus, sidewalk);
    pavementWalkers(MAP, TR.parkBubble.edges, eye, time, sidewalk, {
      cond: SIM.cond,
      car: P,
      range: crowd?.range,
      most: crowd?.capacity,
    });
  }
  crowdEnd();
  VR.plates?.end();
  const update = (attr, n) => {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
  };
  for (const m of VR.list) {
    m.count = (m.userData.source || m.userData).n;
    m.visible = m.count > 0;
    if (!m.visible) continue;
    if (!m.userData.source) {
      if (m.frustumCulled) m.computeBoundingSphere();
      update(m.instanceMatrix, m.count);
    }
    if (m.instanceColor) update(m.instanceColor, m.count);
  }
  VR.lamp.count = nl;
  VR.lamp.visible = nl > 0;
  if (nl) {
    update(VR.lamp.instanceMatrix, nl);
    update(VR.lamp.instanceColor, nl);
  }
  VR.flash.visible = nf > 0;
  if (nf) {
    if (flash.isInstancedBufferGeometry) flash.instanceCount = nf;
    else flash.setDrawRange(0, nf);
    update(FP, nf);
    update(FC, nf);
  }
}
