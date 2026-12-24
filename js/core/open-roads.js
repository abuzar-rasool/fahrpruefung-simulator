import { closuresOf } from './closures.js';
import { roadNet } from './exam-route.js';

const KNOWN = new WeakMap();
const endOf = (e, idx) => (idx === 0 ? e.nb : e.na);

function largestLoop(links) {
  const size = links.length;
  const order = new Int32Array(size).fill(-1);
  const low = new Int32Array(size);
  const waiting = new Uint8Array(size);
  const stack = [];
  let best = [];
  let count = 0;
  for (let root = 0; root < size; root++) {
    if (order[root] >= 0) continue;
    const calls = [{ k: root, at: 0 }];
    while (calls.length) {
      const call = calls[calls.length - 1];
      const { k } = call;
      if (!call.at) {
        order[k] = low[k] = count++;
        stack.push(k);
        waiting[k] = 1;
      }
      const to = links[k][call.at++];
      if (to != null) {
        if (order[to] < 0) calls.push({ k: to, at: 0 });
        else if (waiting[to]) low[k] = Math.min(low[k], order[to]);
        continue;
      }
      calls.pop();
      const parent = calls[calls.length - 1];
      if (parent) low[parent.k] = Math.min(low[parent.k], low[k]);
      if (low[k] !== order[k]) continue;
      const group = stack.splice(stack.lastIndexOf(k));
      for (const q of group) waiting[q] = 0;
      if (group.length > best.length) best = group;
    }
  }
  const inside = new Uint8Array(size);
  for (const k of best) inside[k] = 1;
  return inside;
}

export function loopRoads(net) {
  return largestLoop(
    net.out.map((list) => list.filter((q) => !q.c.closed && q.c.out.kind !== 'ramp').map((q) => q.to)),
  );
}

function stepsToLoop(net, loop) {
  const from = net.out.map(() => []);
  net.edges.forEach((e, j) => {
    for (const idx of [0, 1])
      for (const c of endOf(e, idx).connMap?.[e.id] || [])
        if (!c.bike && !c.closed && !(e.oneway && idx)) from[net.index.get(c.out) * 2 + c.outIdx].push(j * 2 + idx);
  });
  const steps = new Float64Array(loop.length).fill(Infinity);
  let open = [];
  loop.forEach((inside, k) => {
    if (!inside) return;
    steps[k] = 0;
    open.push(k);
  });
  for (let far = 1; open.length; far++) {
    const next = [];
    for (const k of open)
      for (const q of from[k])
        if (steps[q] === Infinity) {
          steps[q] = far;
          next.push(q);
        }
    open = next;
  }
  return steps;
}

export function openRoads(M) {
  const known = KNOWN.get(M.edges);
  if (known) return known;
  closuresOf(M);
  const net = roadNet(M);
  const loop = M.world ? Uint8Array.from(M.edgeList.flatMap((e) => e.loop)) : loopRoads(net);
  const steps = M.world ? Float64Array.from(M.edgeList.flatMap((e) => e.steps)) : stepsToLoop(net, loop);
  const roads = { net, loop, steps };
  KNOWN.set(M.edges, roads);
  return roads;
}

export function stepsBack(M, e, idx) {
  if (e.steps) return e.steps[idx];
  const { net, steps } = openRoads(M);
  return steps[net.index.get(e) * 2 + idx];
}

export function waysOn(M, e, idx) {
  if (e.onward) {
    const turns = endOf(e, idx).connMap[e.id] || [];
    return e.onward[idx].map((i) => turns[i]).filter(Boolean);
  }
  const { net, loop, steps } = openRoads(M);
  const good = net.out[net.index.get(e) * 2 + idx].filter((q) => !q.c.closed && loop[q.to] && !q.c.out.vb);
  if (good.length) return good.map((q) => q.c);
  const open = (endOf(e, idx).connMap?.[e.id] || []).filter((c) => !c.bike && !c.closed);
  const far = (c) => steps[net.index.get(c.out) * 2 + c.outIdx];
  const least = Math.min(...open.map(far));
  return open.filter((c) => far(c) === least);
}
