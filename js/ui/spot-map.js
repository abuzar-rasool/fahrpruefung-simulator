import { MAP } from '../core/map.js';
import { clamp, hyp } from '../core/util.js';
import { neighbourSpot, roamSpot, turnedSpot } from '../sim/roam.js';
import { mapBounds } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { $ } from './dom.js';

const ZOOM = { close: 0.95, choose: 0.5, most: 6, button: 1.6, wheel: 0.0016, pinch: 0.01, line: 16 };
const TOUCH = { slop: 7, marker: 26, side: 6, aim: 14 };
const KEY_STEP = 45;
const NAMES = { main: 0.7, all: 0.9, size: 13, gap: 6, apart: 260 };
const ARROWS = { from: 0.9, room: 26, size: 4, clear: 14 };
const MIDDLE_LINE = 3;
const BIG = ['main', 'land', 'motorway', 'ramp'];
const FAST = ['motorway', 'ramp'];

const VIEW = { w: 1, h: 1, dpr: 1, scale: 1, x: 0, z: 0, whole: true, bounds: null };
const SHOWN = { places: [], spot: null, roam: false, autobahn: false };
const HAND = { fingers: new Map(), from: null, moved: false, aims: false, spread: 0 };
let onChoose = (spot) => spot;
let queued = false;

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const toX = (x) => (x - VIEW.x) * VIEW.scale + VIEW.w / 2;
const toY = (z) => (z - VIEW.z) * VIEW.scale + VIEW.h / 2;
const worldAt = (px, py) => ({
  x: (px - VIEW.w / 2) / VIEW.scale + VIEW.x,
  z: (py - VIEW.h / 2) / VIEW.scale + VIEW.z,
});

function wholeScale() {
  const b = (VIEW.bounds ||= mapBounds(MAP));
  return Math.min(VIEW.w / Math.max(1, b.maxX - b.minX), VIEW.h / Math.max(1, b.maxZ - b.minZ));
}

function moveTo(x, z, scale = VIEW.scale) {
  const least = wholeScale();
  const b = VIEW.bounds;
  VIEW.scale = clamp(scale, least, Math.max(least, ZOOM.most));
  VIEW.whole = VIEW.scale <= least * 1.001;
  VIEW.x = VIEW.whole ? (b.minX + b.maxX) / 2 : clamp(x, b.minX, b.maxX);
  VIEW.z = VIEW.whole ? (b.minZ + b.maxZ) / 2 : clamp(z, b.minZ, b.maxZ);
}

function zoomAt(factor, px = VIEW.w / 2, py = VIEW.h / 2) {
  const least = wholeScale();
  const scale = clamp(VIEW.scale * factor, least, Math.max(least, ZOOM.most));
  const { x, z } = worldAt(px, py);
  moveTo(x - (px - VIEW.w / 2) / scale, z - (py - VIEW.h / 2) / scale, scale);
  redraw();
}

function zoomButton(factor) {
  const [x, y] = SHOWN.spot ? [toX(SHOWN.spot.x), toY(SHOWN.spot.z)] : [];
  if (x > 0 && y > 0 && x < VIEW.w && y < VIEW.h) zoomAt(factor, x, y);
  else zoomAt(factor);
}

const pageZoom = (cv) => cv.getBoundingClientRect().width / Math.max(1, cv.offsetWidth) || 1;

function fitCanvas(cv) {
  VIEW.w = Math.max(1, cv.offsetWidth);
  VIEW.h = Math.max(1, cv.offsetHeight);
  VIEW.dpr = Math.min(2, pageZoom(cv) * (window.devicePixelRatio || 1));
  const [w, h] = [Math.round(VIEW.w * VIEW.dpr), Math.round(VIEW.h * VIEW.dpr)];
  if (cv.width !== w || cv.height !== h) Object.assign(cv, { width: w, height: h });
  moveTo(VIEW.x, VIEW.z, VIEW.whole ? 0 : VIEW.scale);
}

function roadsInView() {
  const a = worldAt(0, 0);
  const b = worldAt(VIEW.w, VIEW.h);
  return MAP.edgeList.filter(
    (e) =>
      (SHOWN.autobahn || !FAST.includes(e.kind)) && e.bb[1] > a.x && e.bb[0] < b.x && e.bb[3] > a.z && e.bb[2] < b.z,
  );
}

function trace(path, e) {
  const last = e.poly.p.length - 1;
  let px = Infinity;
  let py = Infinity;
  e.poly.p.forEach((p, i) => {
    const x = toX(p.x);
    const y = toY(p.z);
    if (i && i < last && Math.abs(x - px) + Math.abs(y - py) < 2) return;
    path[i ? 'lineTo' : 'moveTo'](x, y);
    px = x;
    py = y;
  });
}

function drawRoads(g, roads) {
  const strokes = new Map();
  for (const e of roads) {
    const big = BIG.includes(e.kind);
    const least = big ? clamp(VIEW.scale * 9, 2, 6) : clamp(VIEW.scale * 6, 1, 4);
    const width = Math.round(Math.max(least, e.hw * 2 * VIEW.scale));
    const key = (big ? 1000 : 0) + width;
    if (!strokes.has(key)) strokes.set(key, { big, width, path: new Path2D() });
    trace(strokes.get(key).path, e);
  }
  for (const [, { big, width, path }] of [...strokes].sort((a, b) => a[0] - b[0])) {
    g.strokeStyle = token(big ? '--map-main' : '--map-street');
    g.lineWidth = width;
    g.stroke(path);
  }
}

function drawMiddleLines(g, roads) {
  if (VIEW.scale < MIDDLE_LINE) return;
  const path = new Path2D();
  for (const e of roads) if (!e.oneway) trace(path, e);
  g.save();
  g.setLineDash([3 * VIEW.scale, 3 * VIEW.scale]);
  g.lineCap = 'butt';
  g.strokeStyle = token('--line-hi');
  g.lineWidth = 1;
  g.stroke(path);
  g.restore();
}

function drawOneWays(g, roads, taken) {
  if (VIEW.scale < ARROWS.from) return;
  g.beginPath();
  for (const e of roads) {
    if (!e.oneway || e.len * VIEW.scale < ARROWS.room) continue;
    const q = e.poly.at(e.len / 2);
    if (taken.some((t) => hyp(t.x - toX(q.x), t.y - toY(q.z)) < ARROWS.clear)) continue;
    const at = (along, right) => [
      toX(q.x) + (q.dx * along - q.dz * right) * ARROWS.size,
      toY(q.z) + (q.dz * along + q.dx * right) * ARROWS.size,
    ];
    g.moveTo(...at(-0.5, -1));
    g.lineTo(...at(0.5, 0));
    g.lineTo(...at(-0.5, 1));
  }
  g.strokeStyle = token('--dim');
  g.lineWidth = 1.5;
  g.stroke();
}

function namesInView(g, roads) {
  const best = new Map();
  for (const e of roads) {
    const big = BIG.includes(e.kind);
    if (!e.street || VIEW.scale < (big ? NAMES.main : NAMES.all)) continue;
    const q = e.poly.at(e.len / 2);
    const [x, y] = [toX(q.x), toY(q.z)];
    if (x < 0 || y < 0 || x > VIEW.w || y > VIEW.h) continue;
    const known = best.get(e.street) || [];
    known.push({ text: e.street, x, y, turn: Math.atan2(q.dz, q.dx), big, len: e.len });
    best.set(e.street, known);
  }
  return [...best.values()]
    .flatMap((all) => {
      const kept = [];
      for (const one of all.sort((a, b) => b.len - a.len))
        if (kept.every((k) => hyp(k.x - one.x, k.y - one.y) > NAMES.apart)) kept.push(one);
      return kept;
    })
    .map((one) => ({ ...one, half: g.measureText(one.text).width / 2 }))
    .sort((a, b) => Number(b.big) - Number(a.big) || b.len - a.len);
}

function alongName({ x, y, turn, half }) {
  const count = Math.max(1, Math.ceil(half / NAMES.size));
  return Array.from({ length: count * 2 + 1 }, (_, i) => {
    const at = ((i - count) / count) * half;
    return { x: x + Math.cos(turn) * at, y: y + Math.sin(turn) * at };
  });
}

function drawNames(g, roads) {
  g.font = `500 ${NAMES.size}px ${token('--font')}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 4;
  g.strokeStyle = token('--surface');
  g.fillStyle = token('--ink');
  const taken = SHOWN.spot ? [{ x: toX(SHOWN.spot.x), y: toY(SHOWN.spot.z) }] : [];
  for (const name of namesInView(g, roads)) {
    const dots = alongName(name);
    const near = NAMES.size + NAMES.gap;
    if (dots.some((d) => taken.some((t) => hyp(t.x - d.x, t.y - d.y) < near))) continue;
    taken.push(...dots);
    g.save();
    g.translate(name.x, name.y);
    g.rotate(Math.cos(name.turn) < 0 ? name.turn + Math.PI : name.turn);
    g.strokeText(name.text, 0, 0);
    g.fillText(name.text, 0, 0);
    g.restore();
  }
  return taken;
}

function drawPlace(g, place) {
  g.beginPath();
  g.arc(toX(place.x), toY(place.z), 5, 0, Math.PI * 2);
  g.fillStyle = token('--surface');
  g.strokeStyle = token('--ink');
  g.lineWidth = 2;
  g.stroke();
  g.fill();
}

function drawArrow(g, spot) {
  const [x, y] = [toX(spot.x), toY(spot.z)];
  const [c, s] = [Math.cos(spot.h), Math.sin(spot.h)];
  const at = (along, right) => [x + c * along - s * right, y + s * along + c * right];
  g.beginPath();
  g.moveTo(...at(15, 0));
  g.lineTo(...at(-10, 9));
  g.lineTo(...at(-5, 0));
  g.lineTo(...at(-10, -9));
  g.closePath();
  g.fillStyle = token('--brand');
  g.strokeStyle = token('--bg');
  g.lineWidth = 3;
  g.stroke();
  g.fill();
}

function draw() {
  queued = false;
  const cv = $('spotMap');
  if ($('freeSpot').hidden) return;
  fitCanvas(cv);
  const g = cv.getContext('2d');
  g.setTransform(VIEW.dpr, 0, 0, VIEW.dpr, 0, 0);
  g.clearRect(0, 0, VIEW.w, VIEW.h);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const roads = roadsInView();
  drawRoads(g, roads);
  drawMiddleLines(g, roads);
  drawOneWays(g, roads, drawNames(g, roads));
  for (const place of SHOWN.places) drawPlace(g, place);
  if (SHOWN.spot) drawArrow(g, SHOWN.spot);
  $('bMapOut').disabled = VIEW.whole;
  $('bMapIn').disabled = VIEW.scale >= ZOOM.most;
}

function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}

export function openSpotMap() {
  Object.assign(VIEW, { bounds: null, whole: true });
  Object.assign(SHOWN, { spot: null, roam: false });
  HAND.fingers.clear();
  fitCanvas($('spotMap'));
}

export function showOnMap({ places = [], spot = null, roam = false, autobahn = false }) {
  const arriving = roam && !SHOWN.roam;
  Object.assign(SHOWN, { places, spot, roam, autobahn });
  if (!roam) moveTo(0, 0, 0);
  else if (arriving && spot && VIEW.scale < ZOOM.choose) moveTo(spot.x, spot.z, ZOOM.close);
  redraw();
}

const overMarker = (p) =>
  SHOWN.roam && !!SHOWN.spot && hyp(toX(SHOWN.spot.x) - p.x, toY(SHOWN.spot.z) - p.y) < TOUCH.marker;

function choosePlace(p) {
  const { x, z } = worldAt(p.x, p.y);
  const precision = TOUCH.side / VIEW.scale / 2;
  const spot = roamSpot(MAP, x, z, { heading: SHOWN.roam ? SHOWN.spot?.h : null, precision });
  if (!spot) return;
  uiSfx('select');
  if (VIEW.scale < ZOOM.choose) zoomAt(ZOOM.close / VIEW.scale, toX(spot.x), toY(spot.z));
  onChoose(spot);
}

export function turnStart() {
  const spot = SHOWN.spot && turnedSpot(MAP, SHOWN.spot);
  if (!SHOWN.roam || !spot || spot === SHOWN.spot) return;
  uiSfx('toggle');
  onChoose(spot);
}

function aimAt(p) {
  const { spot } = SHOWN;
  const [dx, dy] = [p.x - toX(spot.x), p.y - toY(spot.z)];
  if (hyp(dx, dy) > TOUCH.aim && dx * Math.cos(spot.h) + dy * Math.sin(spot.h) < 0) turnStart();
}

function pointOf(ev) {
  const cv = $('spotMap');
  const box = cv.getBoundingClientRect();
  const zoom = pageZoom(cv);
  return { x: (ev.clientX - box.left) / zoom, y: (ev.clientY - box.top) / zoom };
}

const middle = () => {
  const [a, b] = [...HAND.fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(1, hyp(a.x - b.x, a.y - b.y)) };
};

function pointerDown(ev) {
  if (ev.button || HAND.fingers.size > 1) return;
  const p = pointOf(ev);
  $('spotMap').setPointerCapture(ev.pointerId);
  HAND.fingers.set(ev.pointerId, p);
  if (HAND.fingers.size > 1) Object.assign(HAND, { moved: true, aims: false });
  else Object.assign(HAND, { from: p, moved: false, aims: overMarker(p) });
}

function pointerMove(ev) {
  const cv = $('spotMap');
  const p = pointOf(ev);
  const last = HAND.fingers.get(ev.pointerId);
  if (!last) {
    cv.style.cursor = overMarker(p) && SHOWN.spot.turnable ? 'alias' : '';
    return;
  }
  if (!HAND.moved && hyp(p.x - HAND.from.x, p.y - HAND.from.y) < TOUCH.slop) return;
  HAND.moved = true;
  if (HAND.fingers.size > 1) {
    const before = middle();
    HAND.fingers.set(ev.pointerId, p);
    const now = middle();
    moveTo(VIEW.x - (now.x - before.x) / VIEW.scale, VIEW.z - (now.y - before.y) / VIEW.scale);
    zoomAt(now.spread / before.spread, now.x, now.y);
    return;
  }
  HAND.fingers.set(ev.pointerId, p);
  if (HAND.aims) {
    aimAt(p);
    return;
  }
  cv.style.cursor = 'grabbing';
  moveTo(VIEW.x - (p.x - last.x) / VIEW.scale, VIEW.z - (p.y - last.y) / VIEW.scale);
  redraw();
}

function pointerUp(ev) {
  if (!HAND.fingers.delete(ev.pointerId)) return;
  $('spotMap').style.cursor = '';
  if (HAND.moved || HAND.fingers.size) return;
  if (HAND.aims) turnStart();
  else choosePlace(HAND.from);
}

function wheel(ev) {
  ev.preventDefault();
  const way = ev.deltaY * (ev.deltaMode ? ZOOM.line : 1);
  const p = pointOf(ev);
  zoomAt(Math.exp(-clamp(way * (ev.ctrlKey ? ZOOM.pinch : ZOOM.wheel), -0.5, 0.5)), p.x, p.y);
}

function keepInView(spot) {
  const edge = Math.min(VIEW.w, VIEW.h) / 5;
  const [x, y] = [toX(spot.x), toY(spot.z)];
  if (x < edge || y < edge || x > VIEW.w - edge || y > VIEW.h - edge) moveTo(spot.x, spot.z);
}

function keyDown(ev) {
  const way = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
  if (way && SHOWN.roam && SHOWN.spot) {
    const next = neighbourSpot(MAP, SHOWN.spot, way[0], way[1], KEY_STEP / VIEW.scale);
    if (next !== SHOWN.spot) {
      keepInView(next);
      onChoose(next);
    }
  } else if (ev.key === '+' || ev.key === '-') zoomButton(ev.key === '+' ? ZOOM.button : 1 / ZOOM.button);
  else if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) turnStart();
  else return;
  ev.preventDefault();
}

export function bindSpotMap(choose) {
  onChoose = choose;
  const cv = $('spotMap');
  cv.addEventListener('pointerdown', pointerDown);
  cv.addEventListener('pointermove', pointerMove);
  cv.addEventListener('pointerup', pointerUp);
  cv.addEventListener('pointercancel', (ev) => HAND.fingers.delete(ev.pointerId));
  cv.addEventListener('wheel', wheel, { passive: false });
  cv.addEventListener('keydown', keyDown);
  $('bMapIn').addEventListener('click', () => zoomButton(ZOOM.button));
  $('bMapOut').addEventListener('click', () => zoomButton(1 / ZOOM.button));
  $('bSpotTurn').addEventListener('click', turnStart);
  new ResizeObserver(redraw).observe(cv);
}
