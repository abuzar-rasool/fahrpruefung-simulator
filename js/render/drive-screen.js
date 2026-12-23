import { gridNear, mapGrids } from '../core/grid.js';
import { CITY, MAP } from '../core/map.js';
import { partOfTown, streetLabel, streetLabelStep } from '../core/whereabouts.js';
import { EX } from '../sim/examiner.js';
import { INTRO } from '../sim/intro-run.js';
import { CAR, P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';

const WIDTH = 1024;
const HEIGHT = 592;
const nearby = [];
function roadMap(s) {
  const { boxes } = mapGrids(MAP);
  const c = Math.cos(P.h);
  const h = Math.sin(P.h);
  const scale = 3.1;
  s.save();
  s.beginPath();
  s.rect(0, 0, WIDTH, HEIGHT);
  s.clip();
  s.fillStyle = '#182a36';
  s.fillRect(0, 0, WIDTH, HEIGHT);
  s.translate(WIDTH / 2, 362);
  s.lineCap = 'round';
  s.lineJoin = 'round';
  const line = (points, color, width) => {
    s.strokeStyle = color;
    s.lineWidth = width;
    s.beginPath();
    for (const point of points) {
      const x = point.x - P.x;
      const z = point.z - P.z;
      s.lineTo((z * c - x * h) * scale, -(x * c + z * h) * scale);
    }
    s.stroke();
  };
  gridNear(boxes, P.x, P.z, 220, nearby);
  for (const i of nearby) {
    const e = boxes.items[i];
    line(e.poly.p, e.kind === 'main' ? '#55738a' : '#38505f', Math.max(7, e.hw * scale * 1.65));
  }
  const way = INTRO.now?.points || P.e?.poly.p;
  if (way) line(way, '#27b7fe', 14);
  s.beginPath();
  s.moveTo(0, -45);
  s.lineTo(34, 31);
  s.lineTo(0, 19);
  s.lineTo(-34, 31);
  s.closePath();
  s.lineWidth = 9;
  s.strokeStyle = '#092b4d';
  s.stroke();
  s.fillStyle = 'white';
  s.fill();
  s.restore();
}
function parking(s) {
  const scale = 49;
  const c = Math.cos(P.h);
  const h = Math.sin(P.h);
  s.fillStyle = '#162b37';
  s.fillRect(0, 0, WIDTH, HEIGHT);
  s.save();
  s.beginPath();
  s.rect(0, 0, WIDTH, HEIGHT);
  s.clip();
  s.translate(WIDTH / 2, 176);
  for (const list of [TR.parked, TR.veh, TR.peds]) {
    for (const o of list) {
      const dx = o.x - P.x;
      const dz = o.z - P.z;
      if (Math.abs(dx) > 14 || Math.abs(dz) > 14 || (o.lv || 0) !== (P.lv || 0)) continue;
      s.save();
      s.translate((dz * c - dx * h) * scale, -(dx * c + dz * h) * scale);
      s.rotate(o.h - P.h);
      s.fillStyle = o.type === 'ped' || o.type === 'bike' ? '#ffc354' : '#889fac';
      const w = o.wid * scale;
      const l = o.len * scale;
      s.beginPath();
      s.roundRect(-w / 2, -l / 2, w, l, 9);
      s.fill();
      s.restore();
    }
  }
  s.fillStyle = '#edf7fe';
  s.beginPath();
  s.roundRect((-CAR.wid * scale) / 2, (-CAR.len * scale) / 2, CAR.wid * scale, CAR.len * scale, 16);
  s.fill();
  s.fillStyle = '#44637b';
  s.fillRect(-34, -62, 68, 31);
  s.fillRect(-34, 45, 68, 28);
  const k = Math.tan(P.wheel / CAR.ratio) / CAR.L;
  for (const side of [-1, 1]) {
    s.beginPath();
    s.strokeStyle = '#71f2c4';
    s.lineWidth = 6;
    for (let i = 0; i <= 30; i++) {
      const d = i * 0.15;
      const ang = k * d;
      const a = (side * CAR.wid) / 2;
      const overhang = CAR.len / 2 - CAR.cRear;
      const x = (k ? (1 - Math.cos(ang)) / k : 0) + a * Math.cos(ang) + overhang * Math.sin(ang);
      const y = CAR.cRear + (k ? Math.sin(ang) / k : d) - a * Math.sin(ang) + overhang * Math.cos(ang);
      s.lineTo(x * scale, y * scale);
    }
    s.stroke();
  }
  s.restore();
}

const LABEL = streetLabel();
function streetNow() {
  if (P.jx) return LABEL;
  const area = MAP.info?.town === 'offenbach' ? partOfTown(CITY.areas, P.x, P.z) : '';
  return streetLabelStep(LABEL, P.e?.street || '', area, EX.t);
}
export function streetBar(s, middle, wide = false) {
  const { street, area } = streetNow();
  if (!street) return;
  const text = street + (area ? ' · ' + area : '');
  s.save();
  s.font = '600 54px Arial';
  s.textBaseline = 'middle';
  s.textAlign = 'center';
  const width = wide ? WIDTH : Math.min(WIDTH - 24, s.measureText(text).width + 60);
  s.fillStyle = '#081422';
  s.beginPath();
  s.roundRect((WIDTH - width) / 2, middle - 43, width, 86, wide ? 0 : 25);
  s.fill();
  s.fillStyle = '#f0f9ff';
  s.fillText(text, WIDTH / 2, middle + 3, width - 40);
  s.restore();
}

export function driveScreen(s) {
  s.save();
  s.scale(s.canvas.width / WIDTH, s.canvas.height / HEIGHT);
  if (P.gear === 'R') parking(s);
  else {
    roadMap(s);
    streetBar(s, 65);
  }
  s.restore();
}
