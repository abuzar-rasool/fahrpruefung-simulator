export const CELL = 32;

const OFF = 1 << 20;
const keyOf = (i, j) => (i + OFF) * 2 * OFF + (j + OFF);

export function makeGrid(cell = CELL) {
  return { cell, cells: new Map(), items: [], stamp: new Uint32Array(0), mark: 0 };
}

function addTo(g, k, i) {
  const list = g.cells.get(k);
  if (list) list.push(i);
  else g.cells.set(k, [i]);
}

export function gridAddBox(g, item, x0, x1, z0, z1) {
  const i = g.items.length;
  g.items.push(item);
  const c = g.cell;
  for (let a = Math.floor(x0 / c); a <= Math.floor(x1 / c); a++)
    for (let b = Math.floor(z0 / c); b <= Math.floor(z1 / c); b++) addTo(g, keyOf(a, b), i);
  return i;
}

export function gridAdd(g, item, x, z) {
  return gridAddBox(g, item, x, x, z, z);
}

export function gridAddSegment(g, item, a, b, pad = 0) {
  return gridAddBox(
    g,
    item,
    Math.min(a.x, b.x) - pad,
    Math.max(a.x, b.x) + pad,
    Math.min(a.z, b.z) - pad,
    Math.max(a.z, b.z) + pad,
  );
}

export function gridAt(g, x, z) {
  return g.cells.get(keyOf(Math.floor(x / g.cell), Math.floor(z / g.cell))) || [];
}

const MANY = 24;
function ascending(list) {
  if (list.length > MANY) return list.sort((p, q) => p - q);
  for (let i = 1; i < list.length; i++) {
    const v = list[i];
    let k = i - 1;
    for (; k >= 0 && list[k] > v; k--) list[k + 1] = list[k];
    list[k + 1] = v;
  }
  return list;
}

export function gridNear(g, x, z, r, out = []) {
  return gridBox(g, x - r, x + r, z - r, z + r, out);
}

export function gridBox(g, x0, x1, z0, z1, out = []) {
  out.length = 0;
  if (g.stamp.length < g.items.length) g.stamp = new Uint32Array(g.items.length * 2);
  g.mark = (g.mark + 1) >>> 0 || 1;
  const c = g.cell;
  const i1 = Math.floor(x1 / c);
  const j1 = Math.floor(z1 / c);
  for (let a = Math.floor(x0 / c); a <= i1; a++)
    for (let b = Math.floor(z0 / c); b <= j1; b++) {
      const list = g.cells.get(keyOf(a, b));
      if (!list) continue;
      for (const i of list)
        if (g.stamp[i] !== g.mark) {
          g.stamp[i] = g.mark;
          out.push(i);
        }
    }
  return ascending(out);
}

const MAP_GRIDS = new WeakMap();

function buildMapGrids(edges) {
  const boxes = makeGrid();
  const segs = makeGrid();
  const zebras = [];
  let hwMax = 0;
  edges.forEach((e, k) => {
    hwMax = Math.max(hwMax, e.hw);
    const b = e.bb;
    gridAddBox(boxes, e, b[0], b[1], b[2], b[3]);
    const p = e.poly.p;
    for (let i = 0; i < p.length - 1; i++) gridAddSegment(segs, { e, k, i }, p[i], p[i + 1]);
    if (e.zebra != null) {
      const c = e.poly.at(e.zebra);
      zebras.push({ e, x: c.x, z: c.z });
    }
  });
  return { boxes, segs, zebras, hwMax };
}

export function mapGrids(M) {
  let g = MAP_GRIDS.get(M.edgeList);
  if (!g || g.boxes.items.length !== M.edgeList.length) {
    g = buildMapGrids(M.edgeList);
    MAP_GRIDS.set(M.edgeList, g);
  }
  return g;
}

const LIST_GRIDS = new WeakMap();

function sameList(g, list) {
  const items = g.items;
  const n = items.length;
  return n === list.length && (n === 0 || (list[0] === items[0] && list[n - 1] === items[n - 1]));
}

export function listGrid(list, cell = CELL, extent = null, loose = null) {
  let g = LIST_GRIDS.get(list);
  if (g && g.cell === cell && sameList(g, list)) return g;
  g = makeGrid(cell);
  g.loose = [];
  for (const o of list) {
    if (loose && loose(o)) {
      g.loose.push(g.items.length);
      g.items.push(o);
      continue;
    }
    const r = extent ? extent(o) : 0;
    gridAddBox(g, o, o.x - r, o.x + r, o.z - r, o.z + r);
  }
  LIST_GRIDS.set(list, g);
  return g;
}

export function listNear(g, x, z, r, out = []) {
  gridNear(g, x, z, r, out);
  if (!g.loose || !g.loose.length) return out;
  out.push(...g.loose);
  return out.sort((p, q) => p - q);
}
