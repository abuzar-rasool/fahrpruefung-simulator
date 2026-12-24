import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { residents } from '../js/render/crowd.js';
import { packBodies, skinnedParts } from '../js/render/crowd-far.js';
import { addAll } from '../js/core/util.js';

const ROOT = path.join(import.meta.dirname, '..');
const TRIANGLES = 760;
const SEAM = 0.35;
const EDGE = 6;

export async function resident(id) {
  const file = fs.readFileSync(path.join(ROOT, 'assets/people/rocketbox', id + '.glb'));
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString('utf8', 20, end));
  doc.materials = doc.materials.map(({ name }) => ({ name }));
  file.fill(32, 20, end);
  file.write(JSON.stringify(doc), 20);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '');
}

function plane(q, n, d, w) {
  const [a, b, c] = n;
  const v = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
  for (let i = 0; i < 10; i++) q[i] += v[i] * w;
}

function error(q, p) {
  const [x, y, z] = p;
  return (
    q[0] * x * x +
    2 * q[1] * x * y +
    2 * q[2] * x * z +
    2 * q[3] * x +
    q[4] * y * y +
    2 * q[5] * y * z +
    2 * q[6] * y +
    q[7] * z * z +
    2 * q[8] * z +
    q[9]
  );
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function simplify(meshes, target) {
  const nodes = [];
  const byPlace = new Map();
  const corners = [];
  for (const [part, m] of meshes.entries()) {
    const { position, uv } = m.geometry.attributes;
    const at = [];
    for (let i = 0; i < position.count; i++) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)];
      const key = (/opacity/.test(m.material.name) ? 'hair' : '') + p.map((v) => v.toFixed(5)).join();
      if (!byPlace.has(key)) {
        byPlace.set(key, nodes.length);
        nodes.push({ p, q: new Float64Array(10), wedges: [], tris: new Set(), live: true, turn: 0 });
      }
      const node = byPlace.get(key);
      nodes[node].wedges.push({ part, i, uv: [uv.getX(i), uv.getY(i)] });
      at.push(node);
    }
    const index = m.geometry.index;
    for (let k = 0; k < index.count; k += 3) {
      const c = [0, 1, 2].map((j) => ({ node: at[index.getX(k + j)], part, i: index.getX(k + j) }));
      if (new Set(c.map((v) => v.node)).size === 3) corners.push(c);
    }
  }
  const edges = new Map();
  for (const [t, c] of corners.entries()) {
    const [a, b, d] = c.map((v) => nodes[v.node].p);
    const area = cross(sub(b, a), sub(d, a));
    const n = unit(area);
    for (let j = 0; j < 3; j++) {
      const u = c[j];
      const v = c[(j + 1) % 3];
      nodes[u.node].tris.add(t);
      plane(nodes[u.node].q, n, -dot(n, a), Math.hypot(...area) / 6);
      const key = Math.min(u.node, v.node) + ',' + Math.max(u.node, v.node);
      const side = u.node < v.node ? u.i + ',' + v.i : v.i + ',' + u.i;
      const e = edges.get(key);
      if (e) {
        e.count++;
        e.seam ||= e.side !== side || e.part !== u.part;
      } else edges.set(key, { u: u.node, v: v.node, n, side, part: u.part, count: 1, seam: false });
    }
  }
  for (const { u, v, n, count, seam } of edges.values()) {
    if (count > 1 && !seam) continue;
    const along = sub(nodes[v].p, nodes[u].p);
    const wall = unit(cross(along, n));
    const weight = dot(along, along) * (count === 1 ? EDGE : SEAM);
    for (const k of [u, v]) plane(nodes[k].q, wall, -dot(wall, nodes[u].p), weight);
  }
  const heap = [];
  const push = (item) => {
    let i = heap.push(item) - 1;
    while (i && heap[(i - 1) >> 1].cost > item.cost) {
      heap[i] = heap[(i - 1) >> 1];
      i = (i - 1) >> 1;
    }
    heap[i] = item;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (!heap.length) return top;
    let i = 0;
    for (;;) {
      let j = 2 * i + 1;
      if (j >= heap.length) break;
      if (j + 1 < heap.length && heap[j + 1].cost < heap[j].cost) j++;
      if (heap[j].cost >= last.cost) break;
      heap[i] = heap[j];
      i = j;
    }
    heap[i] = last;
    return top;
  };
  const offer = (u, v) => {
    const q = nodes[u].q.map((x, i) => x + nodes[v].q[i]);
    const cost = Math.max(0, error(q, nodes[v].p)) + 1e-9 * Math.hypot(...sub(nodes[u].p, nodes[v].p));
    push({ cost, u, v, a: nodes[u].turn, b: nodes[v].turn });
  };
  const around = (u) => {
    const near = new Set();
    for (const t of nodes[u].tris) for (const c of corners[t]) if (c.node !== u) near.add(c.node);
    return near;
  };
  for (const { u, v } of edges.values()) {
    offer(u, v);
    offer(v, u);
  }
  let left = corners.length;
  while (left > target && heap.length) {
    const { u, v, a, b } = pop();
    const from = nodes[u];
    const to = nodes[v];
    if (!from.live || !to.live || from.turn !== a || to.turn !== b) continue;
    const moves = [];
    let fits = true;
    for (const t of from.tris) {
      const c = corners[t];
      if (c.some((k) => k.node === v)) continue;
      const mine = c.find((k) => k.node === u);
      const uv = from.wedges.find((w) => w.part === mine.part && w.i === mine.i)?.uv;
      const options = to.wedges.filter((w) => w.part === mine.part);
      if (!options.length || !uv) {
        fits = false;
        break;
      }
      const reach = (w) => Math.hypot(w.uv[0] - uv[0], w.uv[1] - uv[1]);
      const wedge = options.reduce((x, y) => (reach(y) < reach(x) ? y : x));
      const before = c.map((k) => nodes[k.node].p);
      const after = c.map((k) => (k.node === u ? to.p : nodes[k.node].p));
      const normal = (p) => unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      if (reach(wedge) > 0.16 || dot(normal(before), normal(after)) < 0.25) {
        fits = false;
        break;
      }
      moves.push([mine, wedge]);
    }
    if (!fits) continue;
    for (const [corner, wedge] of moves) {
      corner.node = v;
      corner.i = wedge.i;
    }
    for (const t of from.tris) {
      if (new Set(corners[t].map((k) => k.node)).size < 3 || corners[t].some((k) => k.node === u)) {
        for (const k of corners[t]) nodes[k.node].tris.delete(t);
        corners[t] = null;
        left--;
      } else to.tris.add(t);
    }
    from.live = false;
    for (let i = 0; i < 10; i++) to.q[i] += from.q[i];
    to.turn++;
    for (const w of around(v)) {
      offer(v, w);
      offer(w, v);
    }
  }
  const parts = meshes.map(() => []);
  for (const c of corners)
    if (c)
      addAll(
        parts[c[0].part],
        c.map((k) => k.i),
      );
  return parts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bodies = [];
  for (const id of residents) {
    const { scene } = await resident(id);
    const meshes = skinnedParts(scene);
    const parts = simplify(meshes, TRIANGLES);
    bodies.push(meshes.map((m, k) => ({ vertices: m.geometry.attributes.position.count, index: parts[k] })));
    console.log(
      id,
      meshes.map((m, k) => `${m.material.name} ${m.geometry.index.count / 3} > ${parts[k].length / 3}`),
    );
  }
  const out = path.join(ROOT, 'assets/people/crowd.bin');
  fs.writeFileSync(out, packBodies(bodies));
  console.log(out, fs.statSync(out).size, 'bytes');
}
