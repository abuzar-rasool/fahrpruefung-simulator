import { MAP } from '../core/map.js';
import { addAll, clamp, hyp } from '../core/util.js';
import { neighbourSpot, turnedSpot } from '../sim/roam.js';
import { uiSfx } from '../audio/uisfx.js';
import { tx } from './dom.js';
import { streetNames } from './map-names.js';

const ZOOM = { close: 0.95, choose: 0.5, most: 6, button: 1.6, wheel: 0.0016, pinch: 0.01, line: 16 };
const TOUCH = { slop: 7, marker: 26, side: 6, aim: 14, pin: 20, street: 44 };
const KEY_STEP = 45;
const NAMES = { size: 13, gap: 6, apart: 260 };
const NAMED = {
  from: { 1: 0, 2: 0.13, 3: 0.24 },
  district: { size: 14, until: 0.9 },
  street: { big: 0.05, small: 0.2, step: 25, zooms: 12, tries: 14, covers: 0.75, off: 7 },
};
const MARKS = {
  test: { letter: 'T', color: '--brand', r: 7 },
  station: { letter: 'S', color: '--place-station', r: 7 },
  hospital: { letter: '+', color: '--place-hospital', r: 7 },
  harbour: { letter: '', color: '--place-water', r: 5 },
  other: { letter: '', color: '--place-sight', r: 5 },
};
const PIN = { small: 5, named: 6, chosen: 9, size: 15, gap: 8, covered: 20 };
const ARROWS = { from: 0.9, room: 26, size: 4, clear: 14 };
const MIDDLE_LINE = 3;
const GLIDE = { ms: 520, dip: 0.6, near: 4 };
const BIG = ['main', 'land', 'motorway', 'ramp'];
const FAST = ['motorway', 'ramp'];

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const NO_EDGE = { left: 0, top: 0, right: 0, bottom: 0 };
const roomX = ({ view: { w, edge } }) => Math.max(1, w - edge.left - edge.right);
const roomY = ({ view: { h, edge } }) => Math.max(1, h - edge.top - edge.bottom);
const middleX = (m) => m.view.edge.left + roomX(m) / 2;
const middleY = (m) => m.view.edge.top + roomY(m) / 2;
const toX = (m, x) => (x - m.view.x) * m.view.scale + middleX(m);
const toY = (m, z) => (z - m.view.z) * m.view.scale + middleY(m);
const aroundBoth = (a, b) => ({
  minX: Math.min(a.minX, b.minX),
  maxX: Math.max(a.maxX, b.maxX),
  minZ: Math.min(a.minZ, b.minZ),
  maxZ: Math.max(a.maxZ, b.maxZ),
});
const worldAt = (m, px, py) => ({
  x: (px - middleX(m)) / m.view.scale + m.view.x,
  z: (py - middleY(m)) / m.view.scale + m.view.z,
});

function wholeScale(m) {
  const b = m.world.bounds;
  return Math.min(roomX(m) / Math.max(1, b.maxX - b.minX), roomY(m) / Math.max(1, b.maxZ - b.minZ));
}

function moveTo(m, x, z, scale = m.view.scale) {
  const { view } = m;
  const b = m.world.bounds;
  const least = wholeScale(m);
  view.scale = clamp(scale, least, Math.max(least, ZOOM.most));
  view.whole = view.scale <= least * 1.001;
  view.x = view.whole ? (b.minX + b.maxX) / 2 : clamp(x, b.minX, b.maxX);
  view.z = view.whole ? (b.minZ + b.maxZ) / 2 : clamp(z, b.minZ, b.maxZ);
}

function zoomAt(m, factor, px = middleX(m), py = middleY(m)) {
  m.glide = null;
  const least = wholeScale(m);
  const scale = clamp(m.view.scale * factor, least, Math.max(least, ZOOM.most));
  const { x, z } = worldAt(m, px, py);
  moveTo(m, x - (px - middleX(m)) / scale, z - (py - middleY(m)) / scale, scale);
  redraw(m);
}

const inView = ({ view: { w, h, edge } }, x, y) =>
  x > edge.left && y > edge.top && x < w - edge.right && y < h - edge.bottom;

const chosenSpot = ({ shown: { spot, pins } }) => spot || pins.find((pin) => pin.chosen);

function zoomButton(m, factor) {
  const at = chosenSpot(m);
  const [x, y] = at ? [toX(m, at.x), toY(m, at.z)] : [];
  if (at && inView(m, x, y)) zoomAt(m, factor, x, y);
  else zoomAt(m, factor);
}

const pageZoom = (cv) => cv.getBoundingClientRect().width / Math.max(1, cv.offsetWidth) || 1;

function fitCanvas(m) {
  const { cv, view } = m;
  view.w = Math.max(1, cv.offsetWidth);
  view.h = Math.max(1, cv.offsetHeight);
  view.edge = m.covered();
  view.dpr = Math.min(2, pageZoom(cv) * (window.devicePixelRatio || 1));
  const [w, h] = [Math.round(view.w * view.dpr), Math.round(view.h * view.dpr)];
  if (cv.width !== w || cv.height !== h) Object.assign(cv, { width: w, height: h });
  moveTo(m, view.x, view.z, view.whole ? 0 : view.scale);
}

function roadsInView(m) {
  const a = worldAt(m, 0, 0);
  const b = worldAt(m, m.view.w, m.view.h);
  return m.world.roads.filter(
    (e) => (m.shown.fast || !FAST.includes(e.kind)) && e.bb[1] > a.x && e.bb[0] < b.x && e.bb[3] > a.z && e.bb[2] < b.z,
  );
}

function trace(m, path, e) {
  const last = e.poly.p.length - 1;
  let px = Infinity;
  let py = Infinity;
  e.poly.p.forEach((p, i) => {
    const x = toX(m, p.x);
    const y = toY(m, p.z);
    if (i && i < last && Math.abs(x - px) + Math.abs(y - py) < 2) return;
    path[i ? 'lineTo' : 'moveTo'](x, y);
    px = x;
    py = y;
  });
}

function drawArea(m, g) {
  const { area } = m.shown;
  if (!area?.length) return;
  g.beginPath();
  area.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](toX(m, p.x), toY(m, p.z)));
  g.closePath();
  g.fillStyle = token('--map-area');
  g.strokeStyle = token('--map-area-edge');
  g.lineWidth = 1.5;
  g.fill();
  g.stroke();
}

function drawRoads(m, g, roads) {
  const { scale } = m.view;
  const strokes = new Map();
  for (const e of roads) {
    const big = BIG.includes(e.kind);
    const least = big ? clamp(scale * 9, 2, 6) : clamp(scale * 6, 1, 4);
    const width = Math.round(Math.max(least, e.hw * 2 * scale));
    const key = (big ? 1000 : 0) + width;
    if (!strokes.has(key)) strokes.set(key, { big, width, path: new Path2D() });
    trace(m, strokes.get(key).path, e);
  }
  for (const [, { big, width, path }] of [...strokes].sort((a, b) => a[0] - b[0])) {
    g.strokeStyle = token(big ? '--map-main' : '--map-street');
    g.lineWidth = width;
    g.stroke(path);
  }
}

function drawMiddleLines(m, g, roads) {
  const { scale } = m.view;
  if (scale < MIDDLE_LINE) return;
  const path = new Path2D();
  for (const e of roads) if (!e.oneway) trace(m, path, e);
  g.save();
  g.setLineDash([3 * scale, 3 * scale]);
  g.lineCap = 'butt';
  g.strokeStyle = token('--line-hi');
  g.lineWidth = 1;
  g.stroke(path);
  g.restore();
}

function drawOneWays(m, g, roads, taken) {
  if (m.view.scale < ARROWS.from) return;
  g.beginPath();
  for (const e of roads) {
    if (!e.oneway || e.len * m.view.scale < ARROWS.room) continue;
    const q = e.poly.at(e.len / 2);
    if (taken.some((t) => hyp(t.x - toX(m, q.x), t.y - toY(m, q.z)) < ARROWS.clear)) continue;
    const at = (along, right) => [
      toX(m, q.x) + (q.dx * along - q.dz * right) * ARROWS.size,
      toY(m, q.z) + (q.dz * along + q.dx * right) * ARROWS.size,
    ];
    g.moveTo(...at(-0.5, -1));
    g.lineTo(...at(0.5, 0));
    g.lineTo(...at(-0.5, 1));
  }
  g.strokeStyle = token('--dim');
  g.lineWidth = 1.5;
  g.stroke();
}

function dotsAlong({ x, y, turn = 0, half }) {
  const count = Math.max(1, Math.ceil(half / NAMES.size));
  return Array.from({ length: count * 2 + 1 }, (_, i) => {
    const at = ((i - count) / count) * half;
    return { x: x + Math.cos(turn) * at, y: y + Math.sin(turn) * at };
  });
}

const isFree = (taken, dots, near = NAMES.size + NAMES.gap) =>
  dots.every((d) => taken.every((t) => hyp(t.x - d.x, t.y - d.y) >= near));

function writeText(g, text, x, y, color) {
  g.strokeStyle = token('--surface');
  g.strokeText(text, x, y);
  g.fillStyle = token(color);
  g.fillText(text, x, y);
}

function drawDistricts(m, g, taken) {
  if (m.view.scale > NAMED.district.until) return;
  g.font = `700 ${NAMED.district.size}px ${token('--font')}`;
  for (const one of m.shown.names.filter(({ kind }) => kind === 'district')) {
    const [x, y] = [toX(m, one.x), toY(m, one.z)];
    const text = tx(one.name[0], one.name[1]);
    const half = g.measureText(text).width / 2;
    const dots = dotsAlong({ x, y, half });
    if (!inView(m, x - half, y) || !inView(m, x + half, y) || !isFree(taken, dots)) continue;
    addAll(taken, dots);
    writeText(g, text, x, y, '--map-district');
    m.placed.push({ id: one.id, x, y, textX: x, textY: y, half, text });
  }
}

function drawMark(g, kind, x, y) {
  const { letter, color, r } = MARKS[kind] || MARKS.other;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = token(color);
  g.strokeStyle = token('--bg');
  g.lineWidth = 2;
  g.stroke();
  g.fill();
  if (!letter) return;
  g.font = `800 10px ${token('--font')}`;
  g.fillStyle = token('--bg');
  g.fillText(letter, x, y + 0.5);
}

function drawPlaces(m, g, taken) {
  const { scale } = m.view;
  for (const one of m.shown.names) {
    if (one.kind === 'district' || scale < NAMED.from[one.rank]) continue;
    const [x, y] = [toX(m, one.x), toY(m, one.z)];
    if (!inView(m, x, y)) continue;
    g.font = `600 ${NAMES.size}px ${token('--font')}`;
    const text = tx(one.name[0], one.name[1]);
    const half = g.measureText(text).width / 2;
    const { r } = MARKS[one.kind] || MARKS.other;
    const side = [1, -1].find((way) => {
      const textX = x + way * (r + NAMES.gap + half);
      return (
        inView(m, textX - half, y) &&
        inView(m, textX + half, y) &&
        isFree(taken, [{ x, y }, ...dotsAlong({ x: textX, y, half })])
      );
    });
    if (!side) continue;
    const textX = x + side * (r + NAMES.gap + half);
    addAll(taken, [{ x, y }, ...dotsAlong({ x: textX, y, half })]);
    drawMark(g, one.kind, x, y);
    g.font = `600 ${NAMES.size}px ${token('--font')}`;
    g.lineWidth = 4;
    writeText(g, text, textX, y, '--ink');
    m.placed.push({ id: one.id, x, y, textX, textY: y, half, text });
  }
}

const samplesOf = (street) =>
  (street.samples ||= street.edges.flatMap(({ poly }) => {
    const steps = Math.max(1, Math.round(poly.len / NAMED.street.step));
    return Array.from({ length: steps + 1 }, (_, i) => poly.at((poly.len * i) / steps));
  }));

export function straightPart(samples, at, half) {
  const near = samples.filter((p) => hyp(p.x - at.x, p.z - at.z) <= half);
  if (near.length < 2) return null;
  const [mx, mz] = [0, 1].map((i) => near.reduce((sum, p) => sum + (i ? p.z : p.x), 0) / near.length);
  let [xx, xz, zz] = [0, 0, 0];
  for (const p of near) {
    xx += (p.x - mx) ** 2;
    xz += (p.x - mx) * (p.z - mz);
    zz += (p.z - mz) ** 2;
  }
  const turn = Math.atan2(2 * xz, xx - zz) / 2;
  const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
  let [first, last, off] = [0, 0, 0];
  for (const p of near) {
    const along = (p.x - at.x) * dx + (p.z - at.z) * dz;
    first = Math.min(first, along);
    last = Math.max(last, along);
    off = Math.max(off, Math.abs((p.z - mz) * dx - (p.x - mx) * dz));
  }
  const shift = (at.x - mx) * -dz + (at.z - mz) * dx;
  return { x: at.x + dz * shift, z: at.z - dx * shift, turn, off, reach: Math.min(-first, last) };
}

function streetSpots(m, street, half) {
  const { scale } = m.view;
  const key = Math.round(Math.log(scale) * NAMED.street.zooms);
  if (street.spotsAt !== key) Object.assign(street, { spotsAt: key, spots: new Map() });
  const wide = half / scale;
  const spots = [];
  const seen = street.edges.filter(({ bb }) => {
    const [x, y] = [toX(m, (bb[0] + bb[1]) / 2), toY(m, (bb[2] + bb[3]) / 2)];
    return inView(m, x, y);
  });
  for (const edge of seen.slice(0, NAMED.street.tries)) {
    if (!street.spots.has(edge)) {
      const part = straightPart(samplesOf(street), edge.poly.at(edge.len / 2), wide);
      const fits = part && part.reach >= wide * NAMED.street.covers && part.off * scale < NAMED.street.off;
      street.spots.set(edge, fits ? part : null);
    }
    const part = street.spots.get(edge);
    if (part) spots.push({ x: toX(m, part.x), y: toY(m, part.z), turn: part.turn, half });
  }
  return spots;
}

function drawStreetNames(m, g, taken) {
  g.font = `500 ${NAMES.size}px ${token('--font')}`;
  g.lineWidth = 4;
  const chosen = m.shown.pins.filter((pin) => pin.chosen && pin.name).map(({ name }) => name[0]);
  for (const street of m.streets) {
    if (chosen.includes(street.name[0])) continue;
    if (m.view.scale < (street.big ? NAMED.street.big : NAMED.street.small)) continue;
    const [text] = street.name;
    street.half ||= g.measureText(text).width / 2;
    if (street.len * m.view.scale < street.half) continue;
    const drawn = [];
    for (const spot of streetSpots(m, street, street.half)) {
      const dots = dotsAlong(spot);
      if (!dots.every(({ x, y }) => inView(m, x, y)) || !isFree(taken, dots)) continue;
      if (drawn.some((other) => hyp(other.x - spot.x, other.y - spot.y) < NAMES.apart)) continue;
      drawn.push(spot);
      addAll(taken, dots);
      g.save();
      g.translate(spot.x, spot.y);
      g.rotate(Math.cos(spot.turn) < 0 ? spot.turn + Math.PI : spot.turn);
      writeText(g, text, 0, 0, '--ink');
      g.restore();
    }
  }
}

function drawNames(m, g, taken) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 4;
  drawDistricts(m, g, taken);
  drawPlaces(m, g, taken);
  drawStreetNames(m, g, taken);
  return taken;
}

function drawGround(m, g) {
  for (const [rings, color] of [
    [m.world.green, '--map-green'],
    [m.world.water, '--map-water'],
  ]) {
    if (!rings?.length) continue;
    g.beginPath();
    for (const ring of rings) {
      ring.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](toX(m, p.x), toY(m, p.z)));
      g.closePath();
    }
    g.fillStyle = token(color);
    g.fill('evenodd');
  }
}

const pinRadius = (pin) => (pin.chosen ? PIN.chosen : pin.name ? PIN.named : PIN.small);
const pinFont = (pin) => `${pin.chosen ? 650 : 500} ${PIN.size}px ${token('--font')}`;

const nameSpots = ({ x, y, r, half }) => {
  const [beside, over] = [r + PIN.gap + half, r + PIN.gap + PIN.size / 2];
  return [
    [x + beside, y],
    [x - beside, y],
    [x, y - over],
    [x, y + over],
  ].map(([textX, textY]) => ({ textX, textY, half }));
};

const nameDots = ({ textX, textY, half }) => dotsAlong({ x: textX, y: textY, half });

const isInside = (inside, { textX, textY, half }) =>
  [-half, half].every((dx) => [-PIN.size / 2, PIN.size / 2].every((dy) => inside(textX + dx, textY + dy)));

export function readablePins(pins, inside) {
  const seen = pins
    .filter(({ x, y, r }) => inside(x - r, y - r) && inside(x + r, y + r))
    .toSorted((a, b) => Number(!!b.chosen) - Number(!!a.chosen));
  const kept = [];
  const taken = [];
  for (const pin of seen) {
    const others = seen.filter((other) => other !== pin);
    const spots = nameSpots(pin).filter((spot) => isInside(inside, spot) && isFree(taken, [pin, ...nameDots(spot)]));
    const spot = spots.find((one) => isFree(others, nameDots(one))) || spots[0];
    if (!spot && !pin.chosen) continue;
    kept.push(spot ? { ...pin, ...spot } : { ...pin, text: '' });
    addAll(taken, spot ? [pin, ...nameDots(spot)] : [pin]);
  }
  return kept;
}

function placePins(m, g) {
  const { spot } = m.shown;
  const pins = m.shown.pins.map((pin) => {
    const [x, y, r] = [toX(m, pin.x), toY(m, pin.z), pinRadius(pin)];
    if (!pin.name) return { ...pin, x, y, r, text: '', half: 0, textX: x, textY: y };
    g.font = pinFont(pin);
    const text = tx(pin.name[0], pin.name[1]);
    const covered = !!spot && hyp(toX(m, spot.x) - x, toY(m, spot.z) - y) < PIN.covered;
    return { ...pin, x, y, r, covered, text, half: g.measureText(text).width / 2, textX: x, textY: y };
  });
  const named = pins.filter(({ name }) => name);
  return [...pins.filter(({ name }) => !name), ...readablePins(named, (x, y) => inView(m, x, y))];
}

function drawPin(g, pin) {
  if (!pin.covered) {
    g.beginPath();
    g.arc(pin.x, pin.y, pin.r, 0, Math.PI * 2);
    g.fillStyle = token(pin.chosen ? '--brand' : '--surface');
    g.strokeStyle = token(pin.chosen ? '--bg' : '--ink');
    g.lineWidth = pin.chosen ? 6 : 2.5;
    g.stroke();
    g.fill();
  }
  if (!pin.text) return;
  g.font = pinFont(pin);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = token('--surface');
  g.fillStyle = token(pin.chosen ? '--brand-hi' : '--ink');
  g.strokeText(pin.text, pin.textX, pin.textY);
  g.fillText(pin.text, pin.textX, pin.textY);
}

function drawArrow(m, g, spot) {
  const [x, y] = [toX(m, spot.x), toY(m, spot.z)];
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

function draw(m) {
  m.queued = false;
  if (!m.cv.getClientRects().length) return;
  fitCanvas(m);
  const { cv, view, shown } = m;
  const g = cv.getContext('2d');
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.clearRect(0, 0, view.w, view.h);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const roads = roadsInView(m);
  drawGround(m, g);
  drawArea(m, g);
  drawRoads(m, g, roads);
  drawMiddleLines(m, g, roads);
  const pins = placePins(m, g);
  m.placed = [...pins];
  const taken = pins.flatMap((pin) => [pin, ...(pin.text ? nameDots(pin) : [])]);
  if (shown.spot) taken.push({ x: toX(m, shown.spot.x), y: toY(m, shown.spot.z) });
  drawOneWays(m, g, roads, drawNames(m, g, taken));
  for (const pin of pins.toSorted((a, b) => Number(!!a.chosen) - Number(!!b.chosen))) drawPin(g, pin);
  if (shown.spot?.h != null) drawArrow(m, g, shown.spot);
  else if (shown.spot) drawPin(g, { x: toX(m, shown.spot.x), y: toY(m, shown.spot.z), r: PIN.chosen, chosen: true });
  m.zoomOut.disabled = view.whole;
  m.zoomIn.disabled = view.scale >= ZOOM.most;
}

function redraw(m) {
  if (m.queued) return;
  m.queued = true;
  requestAnimationFrame(() => draw(m));
}

const overMarker = (m, p) => {
  const { spot } = m.shown;
  return !!spot?.turnable && hyp(toX(m, spot.x) - p.x, toY(m, spot.z) - p.y) < TOUCH.marker;
};

const wayToPin = (pin, p) => {
  const beside = pin.text ? Math.max(0, Math.abs(p.x - pin.textX) - pin.half) : Infinity;
  return Math.min(hyp(pin.x - p.x, pin.y - p.y), hyp(beside, p.y - pin.textY));
};

const pinAt = (m, p) =>
  m.placed
    .map((pin) => ({ pin, way: wayToPin(pin, p) }))
    .filter(({ way }) => way < TOUCH.pin)
    .sort((a, b) => a.way - b.way)[0]?.pin;

function choosePlace(m, p) {
  const pin = pinAt(m, p);
  if (pin) {
    uiSfx('select');
    m.onPin(pin.id);
    return;
  }
  if (!m.streetAt) return;
  const { x, z } = worldAt(m, p.x, p.y);
  const { scale } = m.view;
  const spot = m.streetAt(x, z, { heading: m.shown.spot?.h ?? null, precision: TOUCH.side / scale / 2 });
  if (!spot || hyp(spot.x - x, spot.z - z) * scale > TOUCH.street) return;
  uiSfx('select');
  if (scale < ZOOM.choose) zoomAt(m, ZOOM.close / scale, toX(m, spot.x), toY(m, spot.z));
  m.onStreet(spot);
}

function turnStart(m) {
  const { spot } = m.shown;
  if (!spot?.turnable) return;
  uiSfx('toggle');
  m.onStreet(turnedSpot(MAP, spot));
}

function aimAt(m, p) {
  const { spot } = m.shown;
  const [dx, dy] = [p.x - toX(m, spot.x), p.y - toY(m, spot.z)];
  if (hyp(dx, dy) > TOUCH.aim && dx * Math.cos(spot.h) + dy * Math.sin(spot.h) < 0) turnStart(m);
}

function pointOf(m, ev) {
  const box = m.cv.getBoundingClientRect();
  const zoom = pageZoom(m.cv);
  return { x: (ev.clientX - box.left) / zoom, y: (ev.clientY - box.top) / zoom };
}

const middle = ({ hand }) => {
  const [a, b] = [...hand.fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(1, hyp(a.x - b.x, a.y - b.y)) };
};

function pointerDown(m, ev) {
  const { hand } = m;
  if (ev.button || hand.fingers.size > 1) return;
  const p = pointOf(m, ev);
  m.glide = null;
  m.cv.setPointerCapture(ev.pointerId);
  hand.fingers.set(ev.pointerId, p);
  if (hand.fingers.size > 1) Object.assign(hand, { moved: true, aims: false });
  else Object.assign(hand, { from: p, moved: false, aims: overMarker(m, p) });
}

function cursorAt(m, p) {
  if (overMarker(m, p)) return 'alias';
  return m.streetAt || pinAt(m, p) ? 'pointer' : 'grab';
}

function pointerMove(m, ev) {
  const { cv, hand, view } = m;
  const p = pointOf(m, ev);
  const last = hand.fingers.get(ev.pointerId);
  if (!last) {
    cv.style.cursor = cursorAt(m, p);
    return;
  }
  if (!hand.moved && hyp(p.x - hand.from.x, p.y - hand.from.y) < TOUCH.slop) return;
  hand.moved = true;
  if (hand.fingers.size > 1) {
    const before = middle(m);
    hand.fingers.set(ev.pointerId, p);
    const now = middle(m);
    moveTo(m, view.x - (now.x - before.x) / view.scale, view.z - (now.y - before.y) / view.scale);
    zoomAt(m, now.spread / before.spread, now.x, now.y);
    return;
  }
  hand.fingers.set(ev.pointerId, p);
  if (hand.aims) {
    aimAt(m, p);
    return;
  }
  cv.style.cursor = 'grabbing';
  moveTo(m, view.x - (p.x - last.x) / view.scale, view.z - (p.y - last.y) / view.scale);
  redraw(m);
}

function pointerUp(m, ev) {
  const { hand } = m;
  if (!hand.fingers.delete(ev.pointerId)) return;
  m.cv.style.cursor = '';
  if (hand.moved || hand.fingers.size) return;
  if (hand.aims) turnStart(m);
  else choosePlace(m, hand.from);
}

function wheel(m, ev) {
  ev.preventDefault();
  const way = ev.deltaY * (ev.deltaMode ? ZOOM.line : 1);
  const p = pointOf(m, ev);
  zoomAt(m, Math.exp(-clamp(way * (ev.ctrlKey ? ZOOM.pinch : ZOOM.wheel), -0.5, 0.5)), p.x, p.y);
}

function keepInView(m, at) {
  if (m.glide) return;
  const room = Math.min(roomX(m), roomY(m)) / 5;
  const [x, y] = [toX(m, at.x), toY(m, at.z)];
  if (!inView(m, x - room, y - room) || !inView(m, x + room, y + room)) moveTo(m, at.x, at.z);
}

function keepChosen(m) {
  const at = chosenSpot(m);
  if (at && !m.view.whole) keepInView(m, at);
  redraw(m);
}

function glideTo(m, { x, z, span }) {
  const scale = Math.min(roomX(m), roomY(m)) / span;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    moveTo(m, x, z, scale);
    redraw(m);
    return;
  }
  const from = { x: m.view.x, z: m.view.z, scale: m.view.scale };
  const far = hyp(x - from.x, z - from.z) / (span * GLIDE.near);
  const dip = Math.min(GLIDE.dip, far * GLIDE.dip);
  const glide = { at: performance.now() };
  m.glide = glide;
  const step = (now) => {
    if (m.glide !== glide) return;
    const t = clamp((now - glide.at) / GLIDE.ms, 0, 1);
    const f = t * t * (3 - 2 * t);
    const wide = from.scale ** (1 - f) * scale ** f * (1 - dip * Math.sin(Math.PI * f));
    moveTo(m, from.x + (x - from.x) * f, from.z + (z - from.z) * f, Math.max(wide, wholeScale(m) * 1.01));
    if (t < 1) requestAnimationFrame(step);
    else m.glide = null;
    draw(m);
  };
  requestAnimationFrame(step);
}

function stepKey(m, way) {
  m.glide = null;
  const { spot } = m.shown;
  const step = KEY_STEP / m.view.scale;
  if (!m.streetAt || !spot?.edgeId) {
    moveTo(m, m.view.x + way[0] * step, m.view.z + way[1] * step);
    redraw(m);
    return;
  }
  const next = neighbourSpot(MAP, spot, way[0], way[1], step);
  if (next === spot) return;
  keepInView(m, next);
  m.onStreet(next);
}

function keyDown(m, ev) {
  const way = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
  if (way) stepKey(m, way);
  else if (ev.key === '+' || ev.key === '-') zoomButton(m, ev.key === '+' ? ZOOM.button : 1 / ZOOM.button);
  else if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) {
    if (m.shown.spot) turnStart(m);
    else choosePlace(m, { x: middleX(m), y: middleY(m) });
  } else return;
  ev.preventDefault();
}

export function makeMap({
  canvas,
  zoomIn,
  zoomOut,
  turn = null,
  covered = () => NO_EDGE,
  coveredBy = [],
  streetAt = null,
  onStreet = (spot) => {},
  onPin = (id) => {},
}) {
  const m = {
    cv: canvas,
    zoomIn,
    zoomOut,
    covered,
    streetAt,
    onStreet,
    onPin,
    view: { w: 1, h: 1, dpr: 1, scale: 1, x: 0, z: 0, edge: NO_EDGE, whole: true },
    world: { roads: [], bounds: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 } },
    streets: [],
    shown: { pins: [], spot: null, fast: false, area: null, names: [] },
    hand: { fingers: new Map(), from: null, moved: false, aims: false },
    queued: false,
    placed: [],
    glide: null,
  };
  canvas.addEventListener('pointerdown', (ev) => pointerDown(m, ev));
  canvas.addEventListener('pointermove', (ev) => pointerMove(m, ev));
  canvas.addEventListener('pointerup', (ev) => pointerUp(m, ev));
  canvas.addEventListener('pointercancel', (ev) => m.hand.fingers.delete(ev.pointerId));
  canvas.addEventListener('wheel', (ev) => wheel(m, ev), { passive: false });
  canvas.addEventListener('keydown', (ev) => keyDown(m, ev));
  zoomIn.addEventListener('click', () => zoomButton(m, ZOOM.button));
  zoomOut.addEventListener('click', () => zoomButton(m, 1 / ZOOM.button));
  turn?.addEventListener('click', () => turnStart(m));
  const sizes = new ResizeObserver(() => {
    if (!canvas.getClientRects().length) return;
    fitCanvas(m);
    keepChosen(m);
  });
  for (const el of [canvas, ...coveredBy]) sizes.observe(el);
  return {
    open(world, streetAtHere = null) {
      m.hand.fingers.clear();
      m.world = world;
      m.streets = streetNames(world.roads);
      m.streetAt = streetAtHere;
      m.view.whole = true;
      m.glide = null;
      fitCanvas(m);
      redraw(m);
    },
    add({ roads, water = [], green = [], bounds = null }) {
      const { world } = m;
      m.world = {
        ...world,
        roads: world.roads.concat(roads),
        water: (world.water || []).concat(water),
        green: (world.green || []).concat(green),
        bounds: bounds ? aroundBoth(world.bounds, bounds) : world.bounds,
      };
      m.streets = streetNames(m.world.roads);
      redraw(m);
    },
    streets: () => m.streets,
    show({ pins = [], spot = null, fast = false, area = null, names = [] }) {
      m.shown = { pins, spot, fast, area, names };
      keepChosen(m);
    },
    around({ x, z, span, calm = false }) {
      fitCanvas(m);
      if (calm) glideTo(m, { x, z, span });
      else {
        m.glide = null;
        moveTo(m, x, z, Math.min(roomX(m), roomY(m)) / span);
        redraw(m);
      }
    },
    closeUp({ x, z }) {
      m.glide = null;
      if (m.view.scale < ZOOM.choose) moveTo(m, x, z, ZOOM.close);
      redraw(m);
    },
    whole() {
      moveTo(m, 0, 0, 0);
      redraw(m);
    },
  };
}
