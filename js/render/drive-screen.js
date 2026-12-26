import { gridNear, mapGrids } from '../core/grid.js';
import { MAP, realTown } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp } from '../core/util.js';
import { partOfTown, streetLabel, streetLabelStep } from '../core/whereabouts.js';
import { EX } from '../sim/examiner.js';
import { CAR, P } from '../sim/player.js';
import { drivesFreely, testStarts } from '../sim/place-spots.js';
import { TR } from '../sim/traffic.js';
import { tx } from '../ui/dom.js';

const WIDTH = 1024;
const HEIGHT = 592;
const MIDDLE = 362;
const TEST = { r: 34, label: 70, near: 12, bar: 110 };
const nearby = [];
function testMark(s, at, away) {
  const [x, y] = at;
  if (Math.abs(x) > WIDTH / 2 + TEST.r || y < TEST.bar - MIDDLE || y > HEIGHT - MIDDLE + TEST.r) return;
  s.beginPath();
  s.arc(x, y, TEST.r, 0, 2 * Math.PI);
  s.fillStyle = '#8ec5ff';
  s.fill();
  s.lineWidth = 6;
  s.strokeStyle = '#04121f';
  s.stroke();
  s.textAlign = 'center';
  s.textBaseline = 'middle';
  s.font = '700 46px Arial';
  s.fillStyle = '#04121f';
  s.fillText('T', x, y + 2);
  if (away < TEST.near) return;
  const text = tx('Probeprüfung beginnt hier', 'Mock test starts here');
  s.font = '600 50px Arial';
  const side = WIDTH / 2 - s.measureText(text).width / 2 - 16;
  const above = y < 0 && y - 1.5 * TEST.label > TEST.bar - MIDDLE;
  const labelAt = [clamp(x, -side, side), y + (above ? -TEST.label : TEST.label)];
  s.lineWidth = 10;
  s.strokeText(text, ...labelAt);
  s.fillStyle = '#e4f2ff';
  s.fillText(text, ...labelAt);
}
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
  s.translate(WIDTH / 2, MIDDLE);
  s.lineCap = 'round';
  s.lineJoin = 'round';
  const place = (point) => {
    const x = point.x - P.x;
    const z = point.z - P.z;
    return [(z * c - x * h) * scale, -(x * c + z * h) * scale];
  };
  const line = (points, color, width) => {
    s.strokeStyle = color;
    s.lineWidth = width;
    s.beginPath();
    for (const point of points) s.lineTo(...place(point));
    s.stroke();
  };
  gridNear(boxes, P.x, P.z, 220, nearby);
  for (const i of nearby) {
    const e = boxes.items[i];
    line(e.poly.p, e.kind === 'main' ? '#55738a' : '#38505f', Math.max(7, e.hw * scale * 1.65));
  }
  if (drivesFreely()) for (const start of testStarts()) testMark(s, place(start), hyp(start.x - P.x, start.z - P.z));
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
  const area = partOfTown(realTown()?.areas || [], P.x, P.z);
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

const drivesWithoutExaminer = () => EX.roam && !SIM.lesson;
export const hasLivePicture = () =>
  !!MAP.info?.city &&
  !!SIM.help &&
  SIM.state === 'drive' &&
  EX.ab.zone == null &&
  (P.gear === 'R' || drivesWithoutExaminer());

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
