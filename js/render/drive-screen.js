import { gridNear, mapGrids } from '../core/grid.js';
import { MAP } from '../core/map.js';
import { clamp, kmh } from '../core/util.js';
import { CAR, P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';

const nearby = [];
function roadMap(s) {
  const { boxes } = mapGrids(MAP);
  const c = Math.cos(P.h);
  const h = Math.sin(P.h);
  const scale = 3.1;
  s.save();
  s.beginPath();
  s.rect(0, 0, 636, 592);
  s.clip();
  s.fillStyle = '#182a36';
  s.fillRect(0, 0, 636, 592);
  s.translate(318, 362);
  s.lineCap = 'round';
  s.lineJoin = 'round';
  const line = (e, color, width) => {
    s.strokeStyle = color;
    s.lineWidth = width;
    s.beginPath();
    for (const point of e.poly.p) {
      const x = point.x - P.x;
      const z = point.z - P.z;
      s.lineTo((z * c - x * h) * scale, -(x * c + z * h) * scale);
    }
    s.stroke();
  };
  gridNear(boxes, P.x, P.z, 160, nearby);
  for (const i of nearby) {
    const e = boxes.items[i];
    line(e, e.kind === 'main' ? '#55738a' : '#38505f', Math.max(7, e.hw * scale * 1.65));
  }
  if (P.e) line(P.e, '#27b7fe', 14);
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
  s.fillRect(0, 0, 636, 592);
  s.save();
  s.beginPath();
  s.rect(0, 0, 636, 592);
  s.clip();
  s.translate(318, 176);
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

export function driveScreen(s) {
  s.save();
  s.scale(s.canvas.width / 1024, s.canvas.height / 592);
  s.fillStyle = '#09131f';
  s.fillRect(0, 0, 1024, 592);
  if (P.gear === 'R') parking(s);
  else roadMap(s);
  s.fillStyle = '#081422ec';
  s.beginPath();
  s.roundRect(24, 22, 588, 92, 25);
  s.fill();
  s.textBaseline = 'middle';
  s.textAlign = 'center';
  s.font = '600 46px Arial';
  s.fillStyle = '#f0f9ff';
  s.fillText(P.gear === 'R' ? 'R   ·   PARK' : P.e?.street || 'Glowlane', 318, 71, 544);
  s.fillStyle = '#f2f7ff';
  s.font = 'bold 152px Arial';
  s.fillText(String(Math.round(kmh(P.v))), 830, 190);
  s.font = '38px Arial';
  s.fillStyle = '#9bb3c9';
  s.fillText('km/h', 830, 298);
  s.fillStyle = P.abs ? '#ffb84c' : '#60d7ff';
  s.font = 'bold 68px Arial';
  s.fillText(P.abs ? 'ABS' : P.gear === 'D' ? 'D' + P.gearNo : P.gear, 830, 404);
  s.fillStyle = '#25394b';
  s.fillRect(687, 483, 286, 23);
  s.fillStyle = P.brakeIn > 0 ? '#ff736a' : '#67edb9';
  s.fillRect(687, 483, 286 * clamp(P.brakeIn || P.thrEff, 0, 1), 23);
  s.restore();
}
