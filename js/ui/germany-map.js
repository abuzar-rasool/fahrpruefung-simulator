import { escHtml, hyp } from '../core/util.js';
import { uiSfx } from '../audio/uisfx.js';
import { tx } from './dom.js';

const EDGE = { west: 5.75, east: 15.15, south: 47.2, north: 55.12 };
const NARROWING = Math.cos((51.2 * Math.PI) / 180);
const TALL = 1000;
const WIDE = Math.round((TALL * (EDGE.east - EDGE.west) * NARROWING) / (EDGE.north - EDGE.south));
const BIG_TOWNS = 80;
const PIN = { apart: 26, rounds: 24, touch: 20, label: 16, letter: 8.4, line: 22 };
const DOT = { touch: 14 };
const DELAY_MS = 70;

const share = ([lat, lon]) => ({
  x: (lon - EDGE.west) / (EDGE.east - EDGE.west),
  y: (EDGE.north - lat) / (EDGE.north - EDGE.south),
});
const drawn = (at) => {
  const { x, y } = share(at);
  return `${(x * WIDE).toFixed(1)} ${(y * TALL).toFixed(1)}`;
};

export const landPath = (rings) => rings.map((ring) => `M${ring.map(drawn).join('L')}Z`).join('');
export const dotsPath = (towns) => towns.map(({ at }) => `M${drawn(at)}h0`).join('');

export function spreadOut(points, least = PIN.apart) {
  const out = points.map((point) => ({ ...point }));
  for (let round = 0; round < PIN.rounds; round++) {
    let moved = false;
    out.forEach((a, i) => {
      for (const b of out.slice(i + 1)) {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const far = hyp(dx, dy);
        if (far >= least - 0.01) continue;
        const [ux, uy] = far > 0.01 ? [dx / far, dy / far] : [1, 0];
        const push = (least - far) / 2;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        moved = true;
      }
    });
    if (!moved) break;
  }
  return out;
}

const boxOf = (pin, name, side) => {
  const near = pin.x + side * PIN.label;
  const far = near + side * name.length * PIN.letter;
  return { left: Math.min(near, far), right: Math.max(near, far), top: pin.y - PIN.line / 2, bottom: pin.y + 11 };
};
const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const around = ({ x, y }) => ({ left: x - 9, right: x + 9, top: y - 9, bottom: y + 9 });

export function labelSides(pins, width) {
  const taken = [];
  const sides = new Map();
  for (const pin of pins.toSorted((a, b) => Number(!!b.chosen) - Number(!!a.chosen))) {
    const others = pins.filter((other) => other !== pin).map(around);
    const tries = pin.x > width * 0.62 ? [-1, 1] : [1, -1];
    const free = tries.find((side) => {
      const box = boxOf(pin, pin.name, side);
      return box.right < width + 60 && ![...taken, ...others].some((other) => meets(box, other));
    });
    const side = free || (pin.chosen ? tries[0] : 0);
    if (side) taken.push(boxOf(pin, pin.name, side));
    sides.set(pin.id, side);
  }
  return sides;
}

const nameOf = ({ shortDe, shortEn }) => tx(shortDe, shortEn);

export function makeGermanyMap({ box, onCity, onTown }) {
  box.innerHTML =
    `<div class="gLand"><svg viewBox="0 0 ${WIDE} ${TALL}" aria-hidden="true">` +
    '<path class="gGround"/><path class="gDots"/><path class="gDots big"/><line class="gWay" hidden/></svg>' +
    '<div class="gPins"></div><span class="gHint" hidden></span></div>';
  const land = box.querySelector('.gLand');
  const pins = box.querySelector('.gPins');
  const hint = box.querySelector('.gHint');
  const way = box.querySelector('.gWay');
  const m = {
    cities: [],
    towns: [],
    shown: { city: '', town: null, asked: false, nearest: '' },
    placed: [],
    w: 1,
    h: 1,
  };
  land.style.aspectRatio = `${WIDE} / ${TALL}`;

  const onScreen = (at) => {
    const { x, y } = share(at);
    return { x: x * m.w, y: y * m.h };
  };

  function layout() {
    m.w = land.clientWidth || 1;
    m.h = land.clientHeight || 1;
    const { city, town, asked, nearest } = m.shown;
    m.placed = spreadOut(
      m.cities.map((one) => ({ ...onScreen(one.at), id: one.id, name: nameOf(one), chosen: one.id === city })),
    );
    const extra = town ? [{ ...onScreen(town.at), id: 'town', name: town.name, chosen: true }] : [];
    const near = (pin) => ({ ...pin, chosen: pin.chosen || (asked && pin.id === nearest) });
    const sides = labelSides([...extra, ...m.placed.map(near)], m.w);
    for (const pin of [...m.placed, ...extra]) {
      const el = pins.querySelector(`[data-pin="${pin.id}"]`);
      if (!(el instanceof HTMLElement)) continue;
      el.style.left = pin.x.toFixed(1) + 'px';
      el.style.top = pin.y.toFixed(1) + 'px';
      el.dataset.side = { 1: 'right', '-1': 'left' }[sides.get(pin.id)] || 'none';
      el.classList.toggle('on', pin.chosen);
    }
    const target = asked && m.placed.find(({ id }) => id === nearest);
    way.toggleAttribute('hidden', !target);
    if (!target) return;
    const [from] = extra;
    const at = { x1: from.x / m.w, y1: from.y / m.h, x2: target.x / m.w, y2: target.y / m.h };
    for (const [name, value] of Object.entries(at)) way.setAttribute(name, value * (name[0] === 'x' ? WIDE : TALL));
  }

  const pinHtml = (id, name, kind, i = 0) =>
    `<span class="gPin ${kind}" data-pin="${id}" style="--wait: ${i * DELAY_MS}ms"><i></i><b>${escHtml(name)}</b></span>`;

  function paint() {
    const { town, asked } = m.shown;
    pins.innerHTML =
      m.cities.map((city, i) => pinHtml(city.id, nameOf(city), 'lit', i)).join('') +
      (town ? pinHtml('town', town.name, asked ? 'dark asked' : 'dark') : '');
    layout();
  }

  function pointOf(ev) {
    const frame = land.getBoundingClientRect();
    const zoom = frame.width / (land.offsetWidth || 1) || 1;
    return { x: (ev.clientX - frame.left) / zoom, y: (ev.clientY - frame.top) / zoom };
  }

  function hitAt(p) {
    const closest = (list, reach) =>
      list
        .map((one) => ({ one, far: hyp(one.x - p.x, one.y - p.y) }))
        .filter(({ far }) => far < reach)
        .sort((a, b) => a.far - b.far)[0]?.one;
    const city = closest(m.placed, PIN.touch);
    if (city) return { city };
    const town = closest(
      m.towns.map((one) => ({ ...onScreen(one.at), town: one })),
      DOT.touch,
    );
    return town ? { town: town.town, at: town } : null;
  }

  land.addEventListener('pointermove', (ev) => {
    const hit = m.shown.asked ? null : hitAt(pointOf(ev));
    land.style.cursor = hit ? 'pointer' : '';
    hint.hidden = !hit?.town || hit.town === m.shown.town;
    if (hint.hidden) return;
    hint.textContent = hit.town.name;
    hint.style.left = hit.at.x + 'px';
    hint.style.top = hit.at.y + 'px';
  });
  land.addEventListener('pointerleave', () => {
    hint.hidden = true;
  });
  land.addEventListener('click', (ev) => {
    const hit = m.shown.asked ? null : hitAt(pointOf(ev));
    if (!hit) return;
    hint.hidden = true;
    uiSfx('select');
    if (hit.city) onCity(hit.city.id);
    else onTown(hit.town);
  });
  new ResizeObserver(layout).observe(land);

  return {
    open(cities) {
      m.cities = cities;
      land.classList.remove('lights');
      void land.offsetWidth;
      land.classList.add('lights');
    },
    light(outline, towns) {
      if (m.towns.length) return;
      m.towns = towns;
      box.querySelector('.gGround').setAttribute('d', landPath(outline));
      box.querySelector('.gDots').setAttribute('d', dotsPath(towns.slice(BIG_TOWNS)));
      box.querySelector('.gDots.big').setAttribute('d', dotsPath(towns.slice(0, BIG_TOWNS)));
      land.classList.add('drawn');
    },
    show(shown) {
      m.shown = shown;
      paint();
    },
  };
}
