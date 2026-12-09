import * as THREE from 'three';
import './light.js';
import { heightAt } from '../core/levels.js';
import { groundHeight, junctionHeight, profileLine, roadProfiles } from './road-height.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODELS } from '../data/models.js';
import { MODELS_TRAFFIC, MODELS_TRAFFIC_META } from '../data/models_traffic.js';
import { Poly, TAU, bezQ, clamp, mulberry32 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP, RB, RB as STANDARD_RING, buildMap, realTown, sigState } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import { KERB, armKerb, cornerCurve, cornerFits, mouthExt } from '../core/kerbs.js';
import { closureSigns } from '../core/closures.js';
import { TR, railClosed } from '../sim/traffic.js';
import { buildScenery } from './scenery.js';
import { P } from '../sim/player.js';
import { MODELS_PROPS } from '../data/models_props.js';
import { SIGN_IMG } from '../data/signs.js';
import { asphaltTexture, grassTexture, pavingTexture, roadPaintTexture } from './textures.js';

const PIC_ONLY = /^(parkhaus|wild|bumps|slip|signals|danger|peds|bikewarn|walk|narrowR)$/;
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

export class Batch {
  constructor(wear = null) {
    this.wear = wear;
    this.height = null;
    this.pos = [];
    this.uv = [];
    this.idx = [];
    this.n = 0;
  }
  v(x, y, z, u, w) {
    this.pos.push(x, this.height ? y + this.height(x, z) : y, z);
    this.uv.push(u || 0, w || 0);
    return this.n++;
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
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
function ribbon(b, poly, oL, oR, y) {
  const A = poly.offset(oL).p;
  const B = poly.offset(oR).p;
  const n = Math.min(A.length, B.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const a = b.v(A[i].x, y, A[i].z);
    const c = b.v(B[i].x, y, B[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
const wideOf = (e) => (e.nl ? Math.max(...e.nl) : 1);
function laneDividers(B, e, core) {
  if (!e.nl) return;
  const wide = wideOf(e);
  const at = (o) => dashes(B.white, core, o, 0.12, 0.02, 3, 6, 1, core.len - 1);
  if (e.oneway) {
    for (let k = 1; k < e.nl[0]; k++) at((-wide * e.lw) / 2 + k * e.lw);
    return;
  }
  for (const [idx, sg] of [
    [0, 1],
    [1, -1],
  ])
    for (let k = 1; k < e.nl[idx]; k++) at(sg * (e.cs / 2 + e.band - k * e.lw));
}
function roadWithWear(batch, edge) {
  const core = edge.core;
  const center = edge.band ? edge.cs / 2 + edge.band - edge.lw / 2 : (edge.cs + edge.lw) / 2;
  const left = core.offset(-edge.hw).p;
  const right = core.offset(edge.hw).p;
  if (left.length !== core.p.length || right.length !== core.p.length) {
    ribbon(batch, core, -edge.hw, edge.hw, 0);
    return;
  }
  const profile = [
    [-edge.hw, 1],
    [edge.hw, 1],
  ];
  for (const lane of [-center, center]) {
    for (const track of [lane - 0.76, lane + 0.76]) {
      profile.push([track - 0.56, 1], [track, 0.74], [track + 0.56, 1]);
    }
  }
  profile.sort((a, b) => a[0] - b[0]);
  const stations = new Set(core.cum);
  for (let d = 2.5; d < core.len; d += 12) stations.add(d);
  const width = profile.length;
  let row = 0;
  for (const d of [...stations].sort((a, b) => a - b)) {
    const i = core.seg(d);
    const t = (d - core.cum[i]) / (core.cum[i + 1] - core.cum[i]);
    const lx = left[i].x + (left[i + 1].x - left[i].x) * t;
    const lz = left[i].z + (left[i + 1].z - left[i].z) * t;
    const rx = right[i].x + (right[i + 1].x - right[i].x) * t;
    const rz = right[i].z + (right[i + 1].z - right[i].z) * t;
    const fade = Math.min(1, d / 5, (core.len - d) / 5);
    for (const [col, [offset, tint]] of profile.entries()) {
      const w = (offset + edge.hw) / (2 * edge.hw);
      const x = lx + (rx - lx) * w;
      const z = lz + (rz - lz) * w;
      const v = batch.v(x, 0, z);
      batch.wear[v] = 1 - (1 - tint) * fade * (0.75 + 0.25 * Math.sin(x / 14 + z / 23));
      if (row && col) batch.quad(v - width - 1, v - width, v, v - 1);
    }
    row++;
  }
}
function dashes(b, poly, off, w, y, on, gap, s0, s1) {
  for (let s = s0 == null ? 0 : s0; s < (s1 == null ? poly.len : s1) - 0.5; s += on + gap)
    ribbon(b, poly.slice(s, Math.min(s + on, poly.len)), off - w / 2, off + w / 2, y);
}
function wallStrip(b, poly, off, y0, y1) {
  const A = poly.offset(off).p;
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < A.length; i++) {
    const a = b.v(A[i].x, y0, A[i].z);
    const c = b.v(A[i].x, y1, A[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
function slopeRibbon(b, poly, oL, oR, yL, yR) {
  const A = poly.offset(oL).p;
  const C = poly.offset(oR).p;
  const n = Math.min(A.length, C.length, poly.p.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const t = poly.len ? poly.cum[i] / poly.len : 0;
    const a = b.v(A[i].x, yL(t), A[i].z);
    const c = b.v(C[i].x, yR(t), C[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
function slopeWall(b, poly, off, top) {
  const A = poly.offset(off).p;
  const n = Math.min(A.length, poly.p.length);
  let pa = -1;
  let pb = -1;
  for (let i = 0; i < n; i++) {
    const t = poly.len ? poly.cum[i] / poly.len : 0;
    const a = b.v(A[i].x, 0, A[i].z);
    const c = b.v(A[i].x, top(t), A[i].z);
    if (i) b.quad(pa, pb, c, a);
    pa = a;
    pb = c;
  }
}
const KERB_TOP = 0.135;
const WALK_Y = 0.13;
const KERB_W = 0.18;
const SLOPE_W = 0.8;
function kerbPieces(e, side, len) {
  const out = [];
  let at = 0;
  for (const k of e.lowered || []) {
    if (k.side !== side) continue;
    const s0 = Math.max(at + KERB.ramp, k.s0 - e.trimA);
    const s1 = Math.min(len - KERB.ramp, k.s1 - e.trimA);
    if (s1 <= s0) continue;
    if (s0 - KERB.ramp > at) out.push({ s0: at, s1: s0 - KERB.ramp, y0: KERB_TOP, y1: KERB_TOP });
    out.push({ s0: s0 - KERB.ramp, s1: s0, y0: KERB_TOP, y1: k.h + 0.005, kind: k.kind });
    out.push({ s0, s1, y0: k.h + 0.005, y1: k.h + 0.005, kind: k.kind });
    out.push({ s0: s1, s1: s1 + KERB.ramp, y0: k.h + 0.005, y1: KERB_TOP, kind: k.kind });
    at = s1 + KERB.ramp;
  }
  if (at < len) out.push({ s0: at, s1: len, y0: KERB_TOP, y1: KERB_TOP });
  return out;
}
function kerbPiece(B, sl, q, side, hw, lo, hi, bare) {
  const o = (d) => side * (hw + d);
  if (!q.kind) {
    if (!bare) wallStrip(B.kerbV, sl, side * hw, 0, KERB_TOP);
    ribbon(B.walk, sl, lo, hi, WALK_Y);
    if (!bare) ribbon(B.kerb, sl, side > 0 ? hw : -hw - KERB_W, side > 0 ? hw + KERB_W : -hw, KERB_TOP);
    return;
  }
  const y = (t) => q.y0 + (q.y1 - q.y0) * t;
  slopeWall(B.kerbV, sl, side * hw, y);
  if (side > 0) slopeRibbon(B.kerb, sl, o(0), o(KERB_W), y, y);
  else slopeRibbon(B.kerb, sl, o(KERB_W), o(0), y, y);
  const band = q.kind === 'drive' ? B.bay : B.walk;
  if (side > 0) slopeRibbon(band, sl, o(KERB_W), o(KERB_W + SLOPE_W), y, () => WALK_Y);
  else slopeRibbon(band, sl, o(KERB_W + SLOPE_W), o(KERB_W), () => WALK_Y, y);
  if (side > 0) ribbon(B.walk, sl, o(KERB_W + SLOPE_W), hi, WALK_Y);
  else ribbon(B.walk, sl, lo, o(KERB_W + SLOPE_W), WALK_Y);
  if (q.kind !== 'drive' && q.y0 === q.y1) {
    const t0 = KERB_W + SLOPE_W + 0.05;
    if (side > 0) ribbon(B.kerb, sl, o(t0), o(t0 + 0.6), WALK_Y + 0.004);
    else ribbon(B.kerb, sl, o(t0 + 0.6), o(t0), WALK_Y + 0.004);
  }
}
function kerbSide(B, e, core, side, hw, lo, hi) {
  const pieces = kerbPieces(e, side, core.len);
  const from = mouthExt(e, 0, side);
  const to = core.len - mouthExt(e, 1, side);
  if (from || to < core.len) {
    for (const p of pieces) {
      const q = clipPiece(p, from, to);
      if (q) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, false);
    }
    return;
  }
  if (pieces.length === 1) {
    wallStrip(B.kerbV, core, side * hw, 0, KERB_TOP);
    ribbon(B.walk, core, lo, hi, WALK_Y);
    ribbon(B.kerb, core, side > 0 ? hw : -hw - KERB_W, side > 0 ? hw + KERB_W : -hw, KERB_TOP);
    return;
  }
  for (const q of pieces) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, false);
}
function clipPiece(q, from, to) {
  const s0 = Math.max(q.s0, from);
  const s1 = Math.min(q.s1, to);
  if (s1 <= s0) return null;
  const y = (t) => q.y0 + ((q.y1 - q.y0) * (t - q.s0)) / (q.s1 - q.s0 || 1);
  return { ...q, s0, s1, y0: y(s0), y1: y(s1) };
}
function baySideKerbs(B, e, core, side, hw, lo, hi, from, to) {
  for (const p of kerbPieces(e, side, core.len)) {
    const q = clipPiece(p, from, to);
    if (q) kerbPiece(B, core.slice(q.s0, q.s1), q, side, hw, lo, hi, true);
  }
}
function fan(b, c, pts, y) {
  const o = b.v(c.x, y, c.z);
  let prev = b.v(pts[0].x, y, pts[0].z);
  for (let i = 1; i < pts.length; i++) {
    const q = b.v(pts[i].x, y, pts[i].z);
    b.idx.push(o, prev, q);
    prev = q;
  }
}
function rectXZ(b, x0, x1, z0, z1, y) {
  b.quad(b.v(x0, y, z0), b.v(x0, y, z1), b.v(x1, y, z1), b.v(x1, y, z0));
}

function plateRatio(type) {
  return /^zz1002:/.test(type) ? 0.75 : 0.48;
}

function signCanvas(type) {
  const big = /^(ort|exit|ab|z30|vb|fstr|dir)/.test(type);
  const plate = /^(zz|ow_|uml|sn:)/.test(type);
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

const STREETS = [
  'Lindenstraße',
  'Bahnhofstraße',
  'Schulstraße',
  'Gartenstraße',
  'Kirchweg',
  'Bergstraße',
  'Ahornweg',
  'Mühlenweg',
  'Rosenstraße',
  'Feldstraße',
  'Am Markt',
  'Goethestraße',
  'Schillerstraße',
  'Birkenweg',
  'Wiesenweg',
  'Talstraße',
  'Waldstraße',
  'Ringstraße',
  'Kastanienallee',
  'Eichendorffstraße',
  'Mozartstraße',
  'Am Sportplatz',
  'Lessingstraße',
  'Uhlandstraße',
  'Brunnenstraße',
  'Sonnenweg',
  'Blumenstraße',
  'Friedhofstraße',
  'Hirtenweg',
  'Am Anger',
];
const streetName = (e, seed) => {
  if (e.street) return e.street;
  if (e.kind === 'main') return 'Hauptstraße';
  let h = seed | 0;
  for (const ch of e.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return STREETS[Math.abs(h) % STREETS.length];
};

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
    iron: new Batch(),
    red: new Batch(),
    green: new Batch(),
    bay: new Batch(),
    rail: new Batch(),
  };
  const signs = {};
  const poles = [];
  W3.poles = poles;
  const plates = [];
  const plateGrid = new Map();
  const PLATE_CELL = 40;
  const plateCell = (x, z) => Math.floor(x / PLATE_CELL) + ',' + Math.floor(z / PLATE_CELL);
  const platesNear = (x, z) => {
    const out = [];
    const i = Math.floor(x / PLATE_CELL);
    const j = Math.floor(z / PLATE_CELL);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const cell = plateGrid.get(i + di + ',' + (j + dj));
        if (cell) for (const q of cell) out.push(q);
      }
    return out;
  };
  W3.signLog = [];
  W3.signStats = { moved: 0, blocked: 0 };
  const B2 = { ballast: new Batch(), steel: new Batch() };
  W3.booms = [];
  W3.railLamps = new THREE.MeshBasicMaterial({ color: 0x3a0806 });
  const seg0 = (core, end) => core.slice(end - 0.75, end - 0.25);
  const surf = (e) => (e.vb ? B.bay : e.zone ? B.zone : e.kind === 'ramp' ? B.ab : B.asph);
  const kerbJobs = [];
  const K = { walk: new Batch(), kerb: new Batch(), kerbV: new Batch(), bay: new Batch() };

  const profiles = roadProfiles(M);
  const batches = Object.values(B);
  const kerbs = Object.values(K);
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
    if (bat.wear && !e.oneway) roadWithWear(bat, e);
    else ribbon(bat, core, -hw, hw, 0);
    for (const [n, sg] of [
      [e.na, -1],
      [e.nb, 1],
    ])
      if (n.type === 'portal') {
        const p = sg > 0 ? e.poly.at(e.len) : e.poly.at(0);
        const ext = new Poly([
          { x: p.x, z: p.z },
          { x: p.x + p.dx * sg * 500, z: p.z + p.dz * sg * 500 },
        ]);
        ribbon(bat, ext, -hw, hw, 0);
        if (e.cs) {
          ribbon(B.white, ext, e.cs / 2 - 0.06, e.cs / 2 + 0.06, 0.02);
          ribbon(B.white, ext, -e.cs / 2 - 0.06, -e.cs / 2 + 0.06, 0.02);
        } else if (e.center) dashes(B.white, ext, 0, 0.12, 0.02, e.town ? 3 : 4, e.town ? 6 : 8);
        if (e.sw) {
          ribbon(B.walk, ext, hw, hw + e.sw, 0.13);
          ribbon(B.walk, ext, -hw - e.sw, -hw, 0.13);
        }
      }
    if (e.kind === 'ramp') {
      ribbon(B.white, core, -hw + 0.2, -hw + 0.38, 0.02);
      ribbon(B.white, core, hw - 0.38, hw - 0.2, 0.02);
      continue;
    }
    const c2 = e.cs / 2;
    const bl = e.hw - e.bike;
    if (e.cs) centreStrip(e);
    else if (e.center) dashes(B.white, core, e.mid || 0, 0.12, 0.02, e.town ? 3 : 4, e.town ? 6 : 8, 1, core.len - 1);
    laneDividers(B, e, core);
    if (e.turns && e.lanes) turnArrows(e);
    if (e.edgeLine) {
      ribbon(B.white, core, -hw + 0.2, -hw + 0.34, 0.02);
      ribbon(B.white, core, hw - 0.34, hw - 0.2, 0.02);
    }
    if (e.bike) {
      ribbon(B.white, core, bl - 0.12, bl + 0.12, 0.02);
      ribbon(B.white, core, -bl - 0.12, -bl + 0.12, 0.02);
      const k = Math.min(18, core.len / 3);
      ribbon(B.red, core.slice(core.len - k, core.len), bl + 0.14, hw - 0.1, 0.012);
      ribbon(B.red, core.slice(0, k), -hw + 0.1, -bl - 0.14, 0.012);
      ribbon(B.red, core.slice(0, 6), bl + 0.14, hw - 0.1, 0.012);
      ribbon(B.red, core.slice(core.len - 6, core.len), -hw + 0.1, -bl - 0.14, 0.012);
    }
    if (e.sw) {
      for (const side of [1, -1]) {
        const bay = e.bay && e.bay.side === side ? e.bay : null;
        const o0 = side * hw;
        const o1 = side * (hw + (e.median && e.median.sd === side ? KERB_W : e.sw));
        const lo = Math.min(o0, o1);
        const hi = Math.max(o0, o1);
        if (!bay) {
          if (!e.bike && !e.edgeLine) {
            const edge = side * (hw - 0.23);
            for (let distance = side > 0 ? 12 : 26; distance < core.len - 5; distance += 41) {
              const grate = core.slice(distance, distance + 0.6);
              ribbon(B.iron, grate, edge - 0.19, edge + 0.19, 0.014);
              for (let bar = 0; bar < 6; bar++) {
                const start = distance + 0.035 + bar * 0.1;
                ribbon(B.kerbV, core.slice(start, start + 0.036), edge - 0.16, edge + 0.16, 0.018);
              }
            }
          }
          kerbJob(() => kerbSide(K, e, core, side, hw, lo, hi));
          continue;
        }
        const a = bay.s0 - e.trimA;
        const b = bay.s1 - e.trimA;
        const bw = 2.5 * side;
        kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, 0, a));
        kerbJob(() => baySideKerbs(K, e, core, side, hw, lo, hi, b, core.len));
        const mid = core.slice(a, b);
        ribbon(B.bay, mid, Math.min(o0, o0 + bw), Math.max(o0, o0 + bw), 0.004);
        ribbon(B.walk, mid, Math.min(o0 + bw, o1 + bw), Math.max(o0 + bw, o1 + bw), 0.13);
        dashes(B.white, mid, o0, 0.12, 0.02, 1, 1);
        ribbon(B.walk, core.slice(a - 0.3, a), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
        ribbon(B.walk, core.slice(b, b + 0.3), Math.min(o0, o1 + bw), Math.max(o0, o1 + bw), 0.13);
        const q = mid.at(mid.len / 2);
        addSign(
          'park',
          q.x - q.dz * side * (hw + 2.5 + 0.7),
          q.z + q.dx * side * (hw + 2.5 + 0.7),
          Math.atan2(q.dz * side, q.dx * side),
          0.6,
          2.1,
        );
      }
    }
    for (const [n, idx] of [
      [e.nb, 0],
      [e.na, 1],
    ]) {
      const sg = idx === 0 ? 1 : -1;
      const end = idx === 0 ? core.len : 0;
      const solid = n.type === 'light' || n.stop.includes(e.id);
      const yieldL = (n.type === 'prio' && !n.quiet && !n.prio.includes(e.id) && !solid) || n.type === 'roundabout';
      if ((!solid && !yieldL) || (e.oneway && idx === 1)) continue;
      if (e.oneway) {
        if (solid) ribbon(B.white, seg0(core, end), -hw + 0.15, hw - 0.15, 0.02);
        else for (let o = -hw + 0.2; o < hw - 0.6; o += 0.75) ribbon(B.white, seg0(core, end), o, o + 0.5, 0.02);
        continue;
      }
      const seg = idx === 0 ? core.slice(end - 0.75, end - 0.25) : core.slice(0.25, 0.75);
      if (solid) {
        ribbon(B.white, seg, sg > 0 ? c2 + 0.15 : -bl + 0.1, sg > 0 ? bl - 0.1 : -c2 - 0.15, 0.02);
        if (e.tl[idx]) ribbon(B.white, seg, -c2 + 0.15, c2 - 0.15, 0.02);
      } else
        for (let o = 0.2; o < e.lw * wideOf(e) - 0.4; o += 0.75)
          ribbon(B.white, seg, sg > 0 ? o : -o - 0.5, sg > 0 ? o + 0.5 : -o, 0.02);
    }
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
      edgeSign(
        e,
        sd > 0 ? 0 : 1,
        sd > 0 ? e.bus.s - e.trimA + 9 : core.len - (e.bus.s - e.trimA) + 9,
        false,
        'halt',
        0.6,
        2.4,
        3.6,
      );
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
        edgeSign(e, idx, sA - 5.5, false, 'andreas', 1.0, 2.5);
        edgeSign(e, idx, sA - 90, false, 'railwarn', 0.9, 2.3);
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
    if (e.narrow && e.narrow.site)
      for (const idx of [0, 1])
        edgeSign(
          e,
          idx,
          (idx === 0 ? e.narrow.s0 - e.trimA : core.len - (e.narrow.s1 - e.trimA)) - 32,
          false,
          'works',
          0.9,
          2.3,
        );
    if (e.kind === 'main')
      for (let q = 14, k = 0; q < core.len - 10; q += 32, k++) {
        const p = core.at(q);
        const sd = e.median ? -e.median.sd : k % 2 ? 1 : -1;
        const o = hw + (LAMP_PROPS ? 0.5 : e.sw - 0.3);
        poles.push({
          x: p.x - p.dz * sd * o,
          z: p.z + p.dx * sd * o,
          y: profile ? heightAt(profile, e.trimA + q) : 0,
          h: 7.5,
          r: 2.2,
          lamp: Math.atan2(-p.dx * sd, p.dz * sd),
        });
      }
  }

  for (const n of M.nodeList) {
    if (n.type === 'portal' || n.type === 'rampend') continue;
    if (profiles) {
      const h = n.arms.some(({ e }) => profiles.has(e)) ? (x, z) => junctionHeight(n.arms, profiles, x, z) : null;
      for (const batch of batches) batch.height = h;
    }
    const bat = n.arms.every((a) => a.e.zone) ? B.zone : B.asph;
    if (n.type === 'deadend') {
      const a = n.arms[0];
      if (a.e.lot) continue;
      const hw = a.e.hw + 2.2;
      const fx = -a.d.x;
      const fz = -a.d.z;
      const rx = -fz;
      const rz = fx;
      const P4 = (u, w) => ({ x: n.x + fx * u + rx * w, z: n.z + fz * u + rz * w });
      const q = [P4(-4, -hw), P4(5, -hw), P4(5, hw), P4(-4, hw)];
      const q2 = [P4(-4, -hw - 0.2), P4(5.2, -hw - 0.2), P4(5.2, hw + 0.2), P4(-4, hw + 0.2)];
      B.kerb.quad(
        B.kerb.v(q2[0].x, 0.0003, q2[0].z),
        B.kerb.v(q2[1].x, 0.0003, q2[1].z),
        B.kerb.v(q2[2].x, 0.0003, q2[2].z),
        B.kerb.v(q2[3].x, 0.0003, q2[3].z),
      );
      bat.quad(
        bat.v(q[0].x, 0.0006, q[0].z),
        bat.v(q[1].x, 0.0006, q[1].z),
        bat.v(q[2].x, 0.0006, q[2].z),
        bat.v(q[3].x, 0.0006, q[3].z),
      );
      continue;
    }
    if (n.type === 'roundabout') {
      const RB = n.rb || STANDARD_RING;
      const circ = [];
      for (let i = 0; i <= 64; i++)
        circ.push({ x: n.x + RB.outer * Math.cos((i * TAU) / 64), z: n.z + RB.outer * Math.sin((i * TAU) / 64) });
      fan(bat, n, circ, 0.001);
      for (const a of n.arms) {
        const hw = a.e.hw;
        const far = { x: n.x + a.d.x * a.trim, z: n.z + a.d.z * a.trim };
        ribbon(surf(a.e), new Poly([{ x: n.x + a.d.x * 6, z: n.z + a.d.z * 6 }, far]), -hw, hw, 0.0005);
        const ang0 = Math.asin(hw / RB.outer);
        for (const sd of [1, -1]) {
          const rx = -a.d.z * sd;
          const rz = a.d.x * sd;
          const dc = Math.sqrt(RB.outer * RB.outer - hw * hw);
          const A1 = { x: far.x + rx * hw, z: far.z + rz * hw };
          const A2 = { x: n.x + a.d.x * dc + rx * hw, z: n.z + a.d.z * dc + rz * hw };
          const th = a.ang + sd * (ang0 + 0.55);
          const C = { x: n.x + RB.outer * Math.cos(th), z: n.z + RB.outer * Math.sin(th) };
          const ctrl = { x: ((A1.x + C.x) / 2 + A2.x) / 2, z: ((A1.z + C.z) / 2 + A2.z) / 2 };
          fan(bat, A2, bezQ(A1, ctrl, C, 8), 0.0008);
        }
      }
      const isl = [];
      const k1 = [];
      const k2 = [];
      for (let i = 0; i <= 48; i++) {
        const c = Math.cos((i * TAU) / 48);
        const s = Math.sin((i * TAU) / 48);
        isl.push({ x: n.x + RB.island * c, z: n.z + RB.island * s });
        k1.push({ x: n.x + (RB.island + 0.5) * c, z: n.z + (RB.island + 0.5) * s });
        k2.push({ x: n.x + (RB.island + 0.75) * c, z: n.z + (RB.island + 0.75) * s });
      }
      if (RB.mini) fan(B.bay, n, isl, 0.012);
      else {
        fan(B.kerb, n, k1, 0.1);
        fan(B.green, n, isl, 0.22);
      }
      for (let i = 0; i < 48; i++) {
        const b = B.white;
        b.quad(
          b.v(k1[i].x, 0.02, k1[i].z),
          b.v(k2[i].x, 0.02, k2[i].z),
          b.v(k2[i + 1].x, 0.02, k2[i + 1].z),
          b.v(k1[i + 1].x, 0.02, k1[i + 1].z),
        );
      }
      if (!RB.mini) W3.islandTree = { x: n.x, z: n.z };
      continue;
    }
    const pts = [];
    const K = n.arms.length;
    const fits = cornerFits(n);
    for (let i = 0; i < K; i++) {
      const a = n.arms[i];
      const b = n.arms[(i + 1) % K];
      const corner = (wa, wb, fit = fits[i]) => cornerCurve(a, b, wa, wb, 8, fit);
      const inner = corner(a.e.hw, b.e.hw);
      const left = armKerb(a, a.e.hw, -1);
      pts.push({ x: left.x, z: left.z }, ...inner);
      if (K === 2 && Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) > 0.95) continue;
      if (a.e.sw || b.e.sw) {
        const outer = corner(a.e.hw + (a.e.sw || 0), b.e.hw + (b.e.sw || 0), { ...fits[i], push: 0 });
        const outk = corner(a.e.hw + (a.e.sw ? 0.18 : 0), b.e.hw + (b.e.sw ? 0.18 : 0));
        for (let j = 0; j < inner.length - 1; j++) {
          B.walk.quad(
            B.walk.v(inner[j].x, 0.13, inner[j].z),
            B.walk.v(outer[j].x, 0.13, outer[j].z),
            B.walk.v(outer[j + 1].x, 0.13, outer[j + 1].z),
            B.walk.v(inner[j + 1].x, 0.13, inner[j + 1].z),
          );
          B.kerb.quad(
            B.kerb.v(inner[j].x, 0.135, inner[j].z),
            B.kerb.v(outk[j].x, 0.135, outk[j].z),
            B.kerb.v(outk[j + 1].x, 0.135, outk[j + 1].z),
            B.kerb.v(inner[j + 1].x, 0.135, inner[j + 1].z),
          );
        }
      }
    }
    pts.push(pts[0]);
    fan(bat, n, pts, 0.0005);
  }

  if (profiles) for (const batch of batches) batch.height = null;
  if (!M.info.city) buildAutobahn(B);
  placeSigns();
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
  add(B.asph, lam(0x4a4d53, { map: asphT }));
  add(B.zone, lam(0x595c62, { map: asphT }));
  add(B.ab, lam(0x42454a, { map: asphT }));
  const bayMat = lam(0x686b71, { map: asphT });
  add(B.bay, bayMat);
  add(B.red, lam(0xa5503f, Object.assign({ map: asphT }, mark)));
  add(B.white, lam(0xf0f0ee, { ...mark, map: roadPaintTexture() }));
  const walkMat = lam(0xb4b0a8, { map: pavingTexture() });
  const kerbMat = lam(0xd4d0c7);
  const kerbVMat = lam(0xa9a59c);
  add(B.walk, walkMat);
  add(B.kerb, kerbMat);
  add(B.kerbV, kerbVMat, false);
  add(B.iron, lam(0x434746), false);
  add(B.green, lam(0x5d8a4a, { map: grassT }));
  add(B2.ballast, lam(0x6b6259, Object.assign({ map: asphT }, mark)));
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
    const small = (t) => packed && /^sn:/.test(t);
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
  scene.add(poleM);
  if (!M.info.city) buildScenery(scene);
  for (const [height, job] of kerbJobs) {
    if (profiles) for (const batch of kerbs) batch.height = height;
    job();
  }
  add(K.bay, bayMat);
  add(K.walk, walkMat);
  add(K.kerb, kerbMat);
  add(K.kerbV, kerbVMat, false);

  function laneArrow(x, z, fx, fz, kind) {
    const b = B.white;
    const y = 0.021;
    const P2 = (u, w) => b.v(x + fx * u - fz * w, y, z + fz * u + fx * w);
    const quad = (q) => b.quad(P2(q[0], q[1]), P2(q[2], q[3]), P2(q[4], q[5]), P2(q[6], q[7]));
    const tri = (q) => b.idx.push(P2(q[0], q[1]), P2(q[2], q[3]), P2(q[4], q[5]));
    const side = (sg, u0) => {
      quad([u0, -0.09 * sg, u0 + 0.25, -0.09 * sg, u0 + 1.25, 0.85 * sg, u0 + 1.0, 0.85 * sg]);
      tri([u0 + 0.75, 1.1 * sg, u0 + 1.5, 0.6 * sg, u0 + 1.75, 1.6 * sg]);
    };
    if (/S/.test(kind)) {
      quad([0, -0.09, 0, 0.09, 3.4, 0.09, 3.4, -0.09]);
      tri([3.4, -0.34, 3.4, 0.34, 5, 0]);
    } else quad([0, -0.09, 0, 0.09, 2.3, 0.09, 2.3, -0.09]);
    if (/L/.test(kind)) side(-1, kind === 'L' ? 2.1 : 1.3);
    if (/R/.test(kind)) side(1, kind === 'R' ? 2.1 : 1.3);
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
  function addSign(type, x, z, h, size, height, noPole, base) {
    if (PIC_ONLY.test(type) && !SIGN_PICS[type]) return 0;
    const baseY = base ?? groundHeight(M, profiles, x, z);
    const s = signs[type] || (signs[type] = { art: signCanvas(type), q: [] });
    const w = size * (s.art.big ? 1.5 : 1);
    const hh = s.art.plate ? (w * s.art.ratio) / 2 : w / 2;
    const tx = Math.cos(h);
    const tz = Math.sin(h);
    const rx = (-tz * w) / 2;
    const rz = (tx * w) / 2;
    s.q.push([x - rx, height + baseY - hh, z - rz, x + rx, z + rz, height + baseY + hh, tx * 0.03, tz * 0.03]);
    if (!noPole) poles.push({ x: x + tx * 0.05, z: z + tz * 0.05, y: baseY, h: height });
    W3.signLog.push({ type, x, z, h, height, w, pole: !noPole, y: baseY });
    const plate = { x, z, h, lo: height - hh, hi: height + hh, w };
    plates.push(plate);
    const key = plateCell(x, z);
    const cell = plateGrid.get(key);
    if (cell) cell.push(plate);
    else plateGrid.set(key, [plate]);
    return hh * 2;
  }
  function signView(A, B) {
    if (Math.hypot(A.x - B.x, A.z - B.z) < 0.6) return true;
    const dx = Math.cos(A.h);
    const dz = Math.sin(A.h);
    const sd = A.left ? 1 : -1;
    const ay = (A.lo + A.hi) / 2;
    const bx = (-Math.sin(B.h) * B.w) / 2;
    const bz = (Math.cos(B.h) * B.w) / 2;
    for (const d of [12, 20, 30]) {
      const ex = A.x - dx * d - dz * 2.6 * sd;
      const ez = A.z - dz * d + dx * 2.6 * sd;
      const vx = A.x - ex;
      const vz = A.z - ez;
      const wx = 2 * bx;
      const wz = 2 * bz;
      const den = vx * wz - vz * wx;
      if (Math.abs(den) < 1e-9) continue;
      const qx = B.x - bx - ex;
      const qz = B.z - bz - ez;
      const t = (qx * wz - qz * wx) / den;
      const u = (qx * vz - qz * vx) / den;
      if (t > 0.02 && t < 0.97 && u >= 0 && u <= 1) {
        const y = 1.25 + t * (ay - 1.25);
        if (y > B.lo - 0.05 && y < B.hi + 0.05) return false;
      }
    }
    return true;
  }
  function lampPosters(e) {
    const out = poles
      .filter((p) => p.lamp != null)
      .map((p) => ({ x: p.x, z: p.z, h: p.lamp - Math.PI / 2, lo: 1.7, hi: 2.7, w: 0.8 }));
    if (e.town && e.kind !== 'main' && e.kind !== 'zone')
      for (let s = e.trimA + 16, k = 0; s < e.len - e.trimB - 10; s += 34, k++) {
        const p = e.poly.at(s);
        const o = (e.hw + 0.7) * (k % 2 ? 1 : -1);
        out.push({ x: p.x - p.dz * o, z: p.z + p.dx * o, h: Math.atan2(-p.dz, -p.dx), lo: 1.7, hi: 2.7, w: 0.8 });
      }
    return out;
  }
  function edgeSign(e, idx, dist, fromEnd, type, size, height, extra, left) {
    if ((Array.isArray(type) ? type : [type]).some((t) => PIC_ONLY.test(t) && !SIGN_PICS[t])) return;
    const list = Array.isArray(type) ? type : [type];
    const sz = Array.isArray(type) ? size || 0.72 : size || 0.8;
    const y0 = Array.isArray(type) ? height || (e.sw ? 2.0 : 1.5) : height || 2.3;
    const parts = [];
    {
      let y = y0;
      for (let k = list.length - 1; k >= 0; k--) {
        const t = list[k];
        const zz = /^(zz|ow_|uml|sn:)/.test(t);
        const big = /^(z30|vb|fstr|ort|ab|exit|dir)/.test(t);
        const w = sz * (big ? 1.5 : 1);
        const hgt = zz ? w * plateRatio(t) : w;
        parts.unshift({ t, y: Array.isArray(type) ? y + hgt / 2 : y0, w, hgt });
        y += hgt + 0.03;
      }
    }
    const posters = list.some((t) => /^zz1002:/.test(t)) ? lampPosters(e) : [];
    let pos = null;
    for (let k = 0; k < 5; k++) {
      const L = e.core.len;
      const dd = clamp(dist + k * 2.6, Math.min(0.5, L / 2), Math.max(L / 2, L - 1.5));
      const sl = fromEnd ? L - dd : dd;
      const s = e.trimA + (idx === 0 ? sl : L - sl);
      const p = e.poly.at(s);
      const sg = idx === 0 ? 1 : -1;
      const tx = p.dx * sg;
      const tz = p.dz * sg;
      const off = (e.hw + (e.sw ? 0.8 : 1.3) + (extra || 0)) * (left ? -1 : 1);
      pos = { x: p.x - tz * off, z: p.z + tx * off, h: Math.atan2(tz, tx) };
      const mine = parts.map((q) => ({
        x: pos.x,
        z: pos.z,
        h: pos.h,
        lo: q.y - q.hgt / 2,
        hi: q.y + q.hgt / 2,
        w: q.w,
        left,
      }));
      const hid = posters.some((B) => Math.hypot(B.x - pos.x, B.z - pos.z) < 1.5 || mine.some((A) => !signView(A, B)));
      if (!hid && !platesNear(pos.x, pos.z).some((B) => mine.some((A) => !signView(A, B) || !signView(B, A)))) {
        if (k) W3.signStats.moved++;
        break;
      }
      if (k === 4) W3.signStats.blocked++;
    }
    const profile = profiles?.get(M.edges[e.id]);
    const baseY = profile ? heightAt(profile, e.poly.project(pos.x, pos.z).s) : 0;
    if (!Array.isArray(type)) {
      addSign(type, pos.x, pos.z, pos.h, sz, y0, false, baseY);
      plates[plates.length - 1].left = left;
      return;
    }
    parts.forEach((q, k) => {
      addSign(q.t, pos.x, pos.z, pos.h, sz, q.y, k > 0, baseY);
      plates[plates.length - 1].left = left;
    });
  }
  function placeSigns() {
    for (const q of closureSigns(M)) addSign(q.type, q.x, q.z, q.h, q.size, q.height, q.noPole);
    const NR = mulberry32(M.seed * 13 + 5);
    const slots = {};
    const slot = (e, idx, fromEnd) => {
      const k = e.id + idx + fromEnd;
      const v = slots[k] == null ? (fromEnd ? 10 : 5) : slots[k];
      slots[k] = v + 7;
      return Math.min(v, e.core.len * 0.45);
    };
    const city = M.info.city;
    const zl = (e) => (e.zone30 !== undefined ? e.zone30 : e.zone) || e.vb;
    const live = (o) => !o.e.lot && !o.e.dead;
    const realOn = (e) =>
      (e.msigns || []).map((m) => {
        const flip = m.fa !== e.a;
        return { ...m, s: (flip ? 1 - m.at : m.at) * e.len, dir: flip ? -m.dir : m.dir, src: m };
      });
    const realOw = new Set();
    for (const e of M.edgeList)
      for (const m of realOn(e)) {
        if (!m.draw || !/^ow_/.test(m.code)) continue;
        const n = m.node && M.nodes[m.node];
        const o = n && n.armOf && n.armOf[m.arm];
        const ok =
          o &&
          o.canIn &&
          n.arms.some((a) => {
            if (a === o || !a.e.oneway || !a.canOut) return false;
            const cr = -o.d.x * a.d.z + o.d.z * a.d.x;
            return Math.abs(cr) >= 0.5 && cr > 0 === (m.code === 'ow_r');
          });
        m.src.draw = !!ok;
        if (ok) realOw.add(n.id + '|' + o.e.id);
      }
    for (const n of M.nodeList) {
      if (n.type === 'rampend') continue;
      for (const a of n.arms) {
        const e = a.e;
        const others = n.arms.filter((o) => o !== a);
        const oz = city ? others.some((o) => !zl(o.e) && live(o) && o.canIn) : others.some((o) => !zl(o.e));
        const zx = city ? others.some((o) => !zl(o.e) && live(o) && o.canOut) : oz;
        const bs = e.fstr ? others.some((o) => !o.e.fstr && live(o)) : false;
        const E = (t, d) => edgeSign(e, a.outIdx, d == null ? slot(e, a.outIdx, false) : d, false, t);
        const A = (t, d) => edgeSign(e, a.inIdx, d == null ? slot(e, a.inIdx, true) : d, true, t);
        if (e.lot) {
          if (e.oneway && a.end === 1) edgeSign(e, 1, 1.5, false, ['noentry']);
          continue;
        }
        if (a.canOut && n.type !== 'portal' && n.type !== 'deadend') {
          if (e.vb) E(['vb'], 3);
          else if (zl(e) && oz) {
            E(['z30']);
            if (e.oneway) edgeSign(e, a.outIdx, 5, false, ['z30'], 0, 0, 0, true);
          }
          if (!zl(e) && !e.fstr) {
            const diff = others.some((o) => o.e.limit !== e.limit || zl(o.e));
            if (e.school) {
              E(['kinder', 'zz:Schule']);
              E(['l30', 'zz:Mo-Fr|7-17 h']);
            } else if (e.temp) {
              const d = slot(e, a.outIdx, false);
              E(['l30'], d);
              edgeSign(e, a.outIdx, d, false, ['l30'], 0, 0, 0, true);
            } else if (e.town && e.limit === 50) {
              if (others.some((o) => !zl(o.e) && o.e.town && o.e.limit < 50)) E(['l50']);
            } else if (diff && !(e.limit === 100 && !others.some((o) => o.e.limit === 70))) {
              E('l' + e.limit, 7);
              if (e.cs) edgeSign(e, a.outIdx, 7, false, 'l' + e.limit, 0, 0, 0, true);
            }
          }
          if (e.cond) {
            const t = ['l' + e.cond.v, e.cond.when === 'wet' ? 'zz:@wet' : 'zz:' + (e.cond.plate || '22-6 h')];
            const d = slot(e, a.outIdx, false);
            E(t, d);
            if (!e.town) edgeSign(e, a.outIdx, d, false, t, 0, 0, 0, true);
            if (e.cond.when === 'wet') E(['slip', 'zz:@wet']);
          } else if (e.town && !zl(e) && others.some((o) => o.e.cond && o.e.cond.v < e.limit)) E(['l' + e.limit]);
          if ((e.town || e.zone) && n.type !== 'portal')
            edgeSign(e, a.outIdx, 0.8, false, 'sn:' + streetName(e, M.seed), 0.95, 2.7);
          if (e.kind === 'main' && NR() < 0.35) E(['parkhaus', 'zz:→ 300 m']);
          if (e.kind === 'zone' && !e.vb && NR() < 0.12) E(['kinder']);
          if (e.kind === 'land' && !e.cond && NR() < 0.5) E(NR() < 0.5 ? ['wild'] : ['bumps', 'zz:Straßenschäden'], 40);
          if (e.bikeStreet || bs) E(['fstr', 'zz:Kfz frei']);
          if (e.dead) E(['sack'], 3);
          if (n.type === 'prio' && n.prio.includes(e.id) && !e.town) E('prio', 12);
          if (e.bike) E('bike', 18);
          if (!e.town && e.kind !== 'ramp' && others.some((o) => o.e.town))
            edgeSign(e, a.outIdx, 4, false, 'ortE', 0.95, 1.9, 0.4);
          if (e.id === 'r1') edgeSign(e, 0, 14, false, 'ab', 0.8, 2.4);
          if (e.oneway && e.kind !== 'ramp')
            for (const o of others)
              if (o.canIn && !realOw.has(n.id + '|' + o.e.id)) {
                const f = { x: -o.d.x, z: -o.d.z };
                const cr = f.x * a.d.z - f.z * a.d.x;
                if (Math.abs(cr) < 0.5) continue;
                const q = {
                  x: n.x + a.d.x * (a.trim + 1.2) + f.x * (e.hw + 0.9),
                  z: n.z + a.d.z * (a.trim + 1.2) + f.z * (e.hw + 0.9),
                };
                const hh = Math.atan2(f.z, f.x);
                addSign(cr > 0 ? 'ow_r' : 'ow_l', q.x, q.z, hh, 0.95, 2.45);
                if (e.cf) addSign('zz:@bike2', q.x, q.z, hh, 0.7, 2.14, true);
              }
          if (e.kind === 'zone' && !e.vb && !e.dead && e.core.len > 60) {
            const r = NR();
            if (oz && r < 0.5) {
              if (!e.closure) E(['nolkw', 'zz:Anlieger frei']);
            } else if (r < 0.3) E(['park', 'zz:Bewohner frei']);
            else if (r < 0.55) E(['park', 'zz:2 Std.']);
            else if (r < 0.7) E(['nopark', 'zz:Mo-Fr|7-18 h']);
            else if (r < 0.8) E(['nostop']);
          }
          if (e.kind === 'main' && NR() < 0.6) E(['nostop'], 26);
          if (e.kind === 'town' && e.sw && !e.school && !e.temp && e.core.len > 60) {
            const r = NR();
            if (r < 0.3) E(['rw240']);
            else if (r < 0.5) E(['rw241']);
            else if (r < 0.6) E(['nopark', 'zz:Lieferverkehr|frei']);
          }
          if (e.id === 'l4' && a.outIdx === 1) E(['l60', 'zz:@lkw'], 60);
        }
        if (a.canIn && n.type !== 'portal') {
          const zz = () => {
            const f = { x: -a.d.x, z: -a.d.z };
            let code = 'B' + (n.prio.includes(e.id) ? 1 : 0);
            for (const o of others) {
              const th = Math.atan2(f.x * o.d.z - f.z * o.d.x, f.x * o.d.x + f.z * o.d.z);
              code += (th < -0.6 ? 'L' : th > 0.6 ? 'R' : 'S') + (n.prio.includes(o.e.id) ? 1 : 0);
            }
            return 'zz1002:' + code;
          };
          const real = !!(n.signed && e.realAt && e.realAt.includes(n.id));
          const side = n.type === 'prio' && !n.quiet && !n.prio.includes(e.id) && !real;
          if (n.stop.includes(e.id) && !real) A(n.bend ? ['stop', zz()] : ['stop'], 1.2);
          else if (side) A(n.bend ? ['yield', zz()] : ['yield'], 1.2);
          else if (n.type === 'roundabout') A(['yield', 'round'], 1.2);
          else if (n.type === 'light') A([n.groups[0].includes(e.id) ? 'prio' : 'yield'], 3.4);
          if (n.type === 'prio' && !n.quiet && n.prio.includes(e.id) && e.town && !real)
            A(n.bend ? ['prio', zz()] : [e.kind === 'main' ? 'prio' : 'vorfahrt'], 16);
          if (n.gp === e.id) edgeSign(e, a.inIdx, 0.4, true, 'gp', 0.45, 2.2, 0.35);
          if (n.type === 'light' && e.kind === 'land') A(['signals'], 140);
          if (e.vb) A(['vbend'], 4);
          else if (zl(e) && zx) A(['z30end']);
          if (e.bikeStreet || bs) A(['fstrend']);
          if (!e.town && e.kind !== 'ramp' && others.some((o) => o.e.town))
            edgeSign(e, a.inIdx, 4, true, 'ortA', 0.95, 1.9, 0.4);
          if (e.id === 'r2') edgeSign(e, 0, 30, true, 'abend', 0.8, 2.4);
        }
        if (
          e.oneway &&
          e.kind !== 'ramp' &&
          a.end === 1 &&
          n.type !== 'portal' &&
          !realOn(e).some((m) => m.draw && m.code === 'noentry' && m.s > e.len - 40)
        ) {
          const t = e.cf ? ['noentry', 'zz:@bike'] : ['noentry'];
          edgeSign(e, 1, 1.5, false, t);
          edgeSign(e, 1, 1.5, false, t, 0, 0, 0, true);
        }
      }
    }
    W3.realSigns = { drawn: 0, hidden: 0 };
    for (const e of M.edgeList)
      for (const m of realOn(e)) {
        if (!m.draw) {
          W3.realSigns.hidden++;
          continue;
        }
        const idx = m.dir > 0 ? 0 : 1;
        edgeSign(
          e,
          idx,
          idx === 0 ? m.s - e.trimA : e.trimA + e.core.len - m.s,
          false,
          [m.code],
          0,
          0,
          0,
          m.side < 0 && !!e.oneway,
        );
        W3.realSigns.drawn++;
      }
    for (const e of M.edgeList) {
      if (e.id === 'n1') edgeSign(e, 0, 30, true, 'dirS:Altdorf', 1.0, 2.3);
      {
        const n = M.edges.r1 && M.edges.r1.na;
        const a = n && n.armOf[e.id];
        const c = a && a.canIn && e.id !== 'r1' ? (n.connMap[e.id] || []).find((q) => q.out.id === 'r1') : null;
        if (c) {
          const t = 'abd' + (c.turn === 'left' ? 'L' : c.turn === 'right' ? 'R' : 'S');
          edgeSign(e, a.inIdx, 160, true, t, 1.1, 2.4);
          edgeSign(e, a.inIdx, 30, true, t, 1.1, 2.4);
        }
      }
      if (e.id === 'r2') {
        edgeSign(e, 1, 2, false, ['noentry']);
        edgeSign(e, 1, 2, false, ['noentry'], 0, 0, 0, true);
      }
      if (e.id === 'n1' && e.na.type === 'roundabout') {
        const n = e.na;
        const Q = n.rb || RB;
        const th = n.armOf.n1.ang + 0.6;
        const r = Q.outer + 1.3;
        addSign(
          'dirR:Altdorf',
          n.x + r * Math.cos(th),
          n.z + r * Math.sin(th),
          Math.atan2(-Math.cos(th), Math.sin(th)),
          1.0,
          2.3,
        );
      }
      if (e.zebra != null) {
        const zs = e.zebra - e.trimA;
        edgeSign(e, 0, zs - 2.6, false, 'zebra', 0.75, 2.4);
        edgeSign(e, 1, e.core.len - zs - 2.6, false, 'zebra', 0.75, 2.4);
      }
      if (e.narrow && !e.narrow.van)
        for (const idx of [0, 1]) {
          const nw = e.narrow;
          const blocked = idx === (nw.side < 0 ? 1 : 0);
          const d = (idx === 0 ? nw.s0 - e.trimA : e.core.len - (nw.s1 - e.trimA)) - 16;
          if (d > 6) edgeSign(e, idx, d, false, [blocked ? 'gv208' : 'gv308'], 0.7, nw.site ? 1.5 : 0);
        }
    }
    const zo = CW.dOuterE + 1.6;
    addSign('exit500', CW.decel[0] - 500, zo + 0.6, 0, 1.5, 2.6);
    addSign('bake3', CW.decel[0] - 300, zo, 0, 1.3, 1.5);
    addSign('bake2', CW.decel[0] - 200, zo, 0, 1.3, 1.5);
    addSign('bake1', CW.decel[0] - 100, zo, 0, 1.3, 1.5);
    addSign('exit', CW.decel[1] + 22, CW.dEdgeE + 1.2, 0, 1.3, 2.2);
  }
  function buildSignals() {
    const grp = new THREE.Group();
    W3.sigs = [];
    const box = new THREE.BoxGeometry(0.28, 0.95, 0.36);
    const lampG = new THREE.CircleGeometry(0.115, 14);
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
    const mats = () => ({
      r: new THREE.MeshBasicMaterial({ color: 0x330000 }),
      y: new THREE.MeshBasicMaterial({ color: 0x332200 }),
      g: new THREE.MeshBasicMaterial({ color: 0x003300 }),
    });
    for (const n of M.nodeList)
      if (n.type === 'light') {
        const S = {
          n,
          A: mats(),
          B: mats(),
          C: mats(),
          R: mats(),
          I: n.pairIn ? mats() : null,
          left: null,
          right: (n.rarr || [])[0] || null,
        };
        W3.sigs.push(S);
        for (const a of n.arms)
          if (a.canIn) {
            const e = a.e;
            const ln = e.lane[a.inIdx];
            const p = ln.at(ln.len);
            const main = n.groups[0].includes(e.id);
            const own = e.id === n.pairIn ? S.I : main ? S.A : S.C;
            const h = Math.atan2(p.dz, p.dx);
            const lc = e.oneway ? 0 : e.cs / 2 + e.lw / 2;
            if (a.appr) S.left = e.id;
            const head = (lat, hgt, m, arrow, fwd) => {
              const x = p.x - p.dz * lat + p.dx * (fwd || 0.6);
              const z = p.z + p.dx * lat + p.dz * (fwd || 0.6);
              const o = new THREE.Group();
              const profile = profiles?.get(e);
              const y = profile ? heightAt(profile, e.poly.project(x, z).s) : 0;
              o.position.set(x, y, z);
              o.rotation.y = -h;
              const bx = new THREE.Mesh(box, dark);
              bx.position.y = hgt;
              o.add(bx);
              ['r', 'y', 'g'].forEach((k, i) => {
                const l = new THREE.Mesh(arrow === 'right' ? arrowR : arrow ? arrowG : lampG, m[k]);
                l.position.set(-0.145, hgt + 0.3 - i * 0.3, 0);
                l.rotation.y = -Math.PI / 2;
                o.add(l);
              });
              grp.add(o);
              poles.push({ x, z, y, h: hgt - 0.4, r: 1.6 });
            };
            head(e.hw + 0.9 - lc, 2.9, own);
            if (!main && n.rarr && n.rarr.includes(e.id)) head(e.hw + 0.9 - lc, 4.1, S.R, 'right');
            if (a.appr) {
              head(-lc - e.hw - 0.9, 2.9, S.B, true);
              head(-lc - e.hw - 0.9, 4.1, S.B, true);
            } else head(-lc - e.hw - 0.9, 2.9, own);
          }
      }
    W3.sigGroup = grp;
    scene.add(grp);
  }
}

export function updateSignals(t, at = null, reach = Infinity) {
  const r2 = reach * reach;
  const rc = railClosed();
  const down = rc < 0 ? 0 : clamp((rc - 2.5) / 3, 0, 1);
  for (const b of W3.booms) b.rotation.x = (1 - down) * 1.35;
  W3.railLamps.color.setHex(rc >= 0 && (t * 2) % 1 < 0.6 ? 0xff2a1f : 0x3a0806);
  W3.train.visible = TR.train.on;
  W3.train.position.set(TR.train.x, 0, TR.train.z);
  for (const S of W3.sigs) {
    if (at && (S.n.x - at.x) ** 2 + (S.n.z - at.z) ** 2 > r2) continue;
    for (const g of ['A', 'B', 'C', 'R', 'I']) {
      if ((g === 'R' && !S.right) || (g === 'I' && !S.n.pairIn)) continue;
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
      const m = S[g];
      m.r.color.setHex(st === 'r' || st === 'ry' ? 0xff2a1f : 0x3a0806);
      m.y.color.setHex(st === 'y' || st === 'ry' ? 0xffc21a : 0x3a2c05);
      m.g.color.setHex(st === 'g' ? 0x2cff6a : 0x063a14);
    }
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
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = m !== VR.lamp;
    scene.add(m);
    if (m !== VR.glass && m !== VR.wheel) for (let i = 0; i < m.count; i++) m.setColorAt(i, VR.col);
  }
}
function vehicleHeight(v, profiles, x = v.x, z = v.z) {
  if (!profiles) return 0;
  if (v.conn?.node) return junctionHeight(v.conn.node.arms, profiles, x, z);
  const e = v.ab ? CW.edgeAt?.(v.s) : v.e || v.heightEdge;
  const profile = profiles.get(e);
  return profile ? heightAt(profile, e.poly.project(x, z).s) : 0;
}
function vehiclePitch(v, profiles, y) {
  if (!y) return 0;
  const c = Math.cos(v.h) * 1.5;
  const s = Math.sin(v.h) * 1.5;
  return Math.atan2(vehicleHeight(v, profiles, v.x + c, v.z + s) - vehicleHeight(v, profiles, v.x - c, v.z - s), 3);
}

function vehSyncBox(time) {
  const profiles = roadProfiles(MAP);
  let baseY = 0;
  let pitch = 0;
  const d = VR.d;
  const col = VR.col;
  const n = { body: 0, box: 0, lamp: 0, wheel: 0 };
  const blink = (time * 1.5) % 1 < 0.5;
  const part = (mesh, i, v, ox, oy, oz, sx, sy, sz, hex) => {
    const c = Math.cos(v.h);
    const s = Math.sin(v.h);
    const lx = ox * Math.cos(pitch) - oy * Math.sin(pitch);
    const ly = ox * Math.sin(pitch) + oy * Math.cos(pitch);
    d.position.set(v.x + c * lx - s * oz, ly + baseY, v.z + s * lx + c * oz);
    d.rotation.set(0, -v.h, pitch);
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
    baseY = vehicleHeight(v, profiles);
    pitch = vehiclePitch(v, profiles, baseY);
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
        const on = (v.ind === sd && blink) || haz ? 0xffa200 : 0x6a4500;
        const iz = sd * Wd * (car ? 0.415 : 0.47);
        const ix = car ? 0.07 : 0.02;
        part(VR.lamp, n.lamp++, v, fx - ix, hy, iz, 0.09, 0.1, 0.1, on);
        part(VR.lamp, n.lamp++, v, -L / 2 + ix, ty, iz, 0.09, 0.1, 0.1, on);
      }
    }
  };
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

const VEH_LOD2 = 58 * 58;
export function vehInit(scene) {
  if (!MG.tr || !MG.tr.hatch) {
    vehInitBox(scene);
    return;
  }
  VR.tr = true;
  VR.meta = MODELS_TRAFFIC_META;
  VR.parts = {};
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
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = !!sh;
    if (paint) {
      VR.col.setHex(0xffffff);
      for (let i = 0; i < n; i++) m.setColorAt(i, VR.col);
    }
    (VR.parts[k] = VR.parts[k] || []).push({ m, paint });
    VR.list.push(m);
    scene.add(m);
  };
  VR.d = new THREE.Object3D();
  VR.col = new THREE.Color(0xffffff);
  for (const k in MG.tr)
    for (const p of ['paint', 'glass', 'trim'])
      if (MG.tr[k][p]) add(k, MG.tr[k][p], mats[p], p === 'paint', cap(k), shadow(k, p));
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
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'color'])
      geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(72), 3).setUsage(THREE.DynamicDrawUsage));
    VR.flash = new THREE.Points(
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
    geo.setDrawRange(0, 0);
    scene.add(VR.flash);
  }
  VR.lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), VR.max * 16);
  VR.lamp.frustumCulled = false;
  VR.lamp.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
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
  } else if (r < 0.965 && !v.ab && !v.parked) {
    k = 'hatch';
    sign = 'fsign';
  } else if (r < 0.98) {
    k = 'police';
    c = 0xffffff;
  }
  v._k = k;
  v._klo = k === 'rtw' || k === 'dvan' ? k : k === 'vanp' ? 'van_lo' : k === 'police' ? 'estate_lo' : k + '_lo';
  v._c = c;
  v._clo = k === 'police' ? 0xc9cdd2 : c;
  v._sign = sign;
}
export function vehSync(time) {
  if (!VR.tr) {
    vehSyncBox(time);
    return;
  }
  const profiles = roadProfiles(MAP);
  let baseY = 0;
  let pitch = 0;
  const d = VR.d;
  const col = VR.col;
  const M = VR.meta;
  const blink = (time * 1.5) % 1 < 0.5;
  const px = P.x;
  const pz = P.z;
  const dt = Math.min(0.1, Math.max(0, time - (VR.t == null ? time : VR.t)));
  VR.t = time;
  for (const m of VR.list) m.userData.n = 0;
  let nl = 0;
  let nf = 0;
  const lmax = VR.lamp.count;
  const FP = VR.flash.geometry.attributes.position;
  const FC = VR.flash.geometry.attributes.color;
  const dim = SIM.env && (SIM.env.dark || SIM.env.rain || SIM.env.fog);
  const place = (v, ox, oy, oz, sx, sy, sz, ry, rz) => {
    const c = Math.cos(v.h);
    const s = Math.sin(v.h);
    const lx = ox * Math.cos(pitch) - oy * Math.sin(pitch);
    const ly = ox * Math.sin(pitch) + oy * Math.cos(pitch);
    d.position.set(v.x + c * lx - s * oz, ly + baseY, v.z + s * lx + c * oz);
    d.rotation.set(0, -v.h + (ry || 0), (rz || 0) + Math.cos(ry || 0) * pitch);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    return d.matrix;
  };
  const put = (k, v, ox, oy, oz, sx, sy, sz, hex, ry, rz) => {
    const parts = VR.parts[k];
    if (!parts) return;
    const mx = place(v, ox, oy, oz, sx, sy, sz, ry, rz);
    for (const p of parts) {
      const m = p.m;
      const i = m.userData.n;
      if (i >= m.userData.cap) continue;
      m.setMatrixAt(i, mx);
      if (p.paint) m.setColorAt(i, col.setHex(hex == null ? 0xffffff : hex));
      m.userData.n++;
    }
  };
  const lampHex = (role, v, sd) => {
    if (role === 'head') return v.parked ? 0x8f8c82 : 0xfff2d0;
    if (role === 'tail') return v.brake ? 0xff2a1a : 0x7a100a;
    if (role === 'cbl') return v.brake ? 0xff3322 : 0x2c0907;
    if (role === 'indF' || role === 'indR' || role === 'indS')
      return (v.ind === sd && blink) || (v.haz && blink) ? 0xffa200 : role === 'indS' ? 0x3a2a12 : 0x6a4500;
    if (role === 'mark') return 0xc88400;
    if (role === 'disp') return 0xffb52a;
    if (role === 'beacon') return blink ? 0xffb400 : 0x6a4500;
    if (!v.siren) return 0x1c2f7a;
    const t = (time * 2.4) % 1;
    const q = (t * 2) % 1;
    return (sd >= 0 ? t < 0.5 : t >= 0.5) && (q < 0.34 || (q > 0.5 && q < 0.84)) ? 0x6aa2ff : 0x14235c;
  };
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
      put(k, v, w[0] * s, w[1] * s, w[2] * s, ws, ws, ws, null, fl ? Math.PI : 0, fl ? v._wr : -v._wr);
    }
  };
  const one = (v) => {
    baseY = vehicleHeight(v, profiles);
    pitch = vehiclePitch(v, profiles, baseY);
    const far = (v.x - px) * (v.x - px) + (v.z - pz) * (v.z - pz) > VEH_LOD2;
    if (v.type === 'car' || v.type === 'truck' || v.type === 'bus')
      v._wr = ((v._wr || 0) + (v.v * dt) / (v.type === 'car' ? 0.32 : 0.5)) % (Math.PI * 2);
    if (v.type === 'car') {
      if (!v._k) vehStyle(v);
      const m = M[v._k] || M.hatch;
      const s = v._s || 1;
      const big = v._klo === v._k;
      put(far ? v._klo : v._k, v, 0, 0, 0, s, s, s, far ? v._clo : v._c);
      if (!far || big) wheels(v, m.wheels, 'wheel', s, big ? (s * m.r) / 0.316 : 1);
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
      put('bus', v, 0, 0, 0, 1, 1, 1, v.color);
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
      put('bike', v, 0, 0, 0, 1, 1, 1, v._fc);
      put('rider', v, 0, 0, 0, 1, 1, 1, v.color);
      v._cr = ((v._cr || vehHash(v, 7) * 6) + ((v.v * dt) / 0.34) * 0.42) % (Math.PI * 2);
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
      const sw = Math.sin(time * (v.child ? 12 : 8.5) + (v.id || 0)) * 0.42 * (v.v > 0.3 ? 1 : 0);
      put(v._pk, v, 0, 0, 0, k, k, k, v.color);
      for (const sd of [1, -1]) {
        put('leg', v, 0, 0.885 * k, sd * 0.088 * k, k, k, k, v._tc, 0, sd * sw);
        put('arm', v, 0, 1.415 * k, sd * 0.235 * k, k, k, k, v.color, 0, -sd * sw * 0.75);
      }
    }
  };
  for (const v of TR.veh) one(v);
  for (const v of TR.ab) one(v);
  for (const v of TR.parked) one(v);
  for (const v of TR.peds) one(v);
  for (const m of VR.list) {
    m.count = m.userData.n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  VR.lamp.count = nl;
  VR.lamp.instanceMatrix.needsUpdate = true;
  VR.lamp.instanceColor.needsUpdate = true;
  VR.flash.geometry.setDrawRange(0, nf);
  FP.needsUpdate = true;
  FC.needsUpdate = true;
}
