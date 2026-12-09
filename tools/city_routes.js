import { CITY, MAP } from '../js/core/map.js';
import { useCity } from '../test/helpers/fingerprint.js';

const USAGE = `node tools/city_routes.js [city|exam] [from-to]
  plans the exam routes of the whole-city Offenbach for the seeds (default city 1-40) and prints
  the first turn at the first signal, the districts, the task order, the Autobahn and Frankfurt parts,
  and how much two routes share (length of common streets over the shorter route)`;

const kind = process.argv[2] || 'city';
const [from, to] = (process.argv[3] || '1-40').split('-').map(Number);
if (!/^(city|exam)$/.test(kind) || !(from <= to)) {
  console.log(USAGE);
  process.exit(2);
}

const near = (p) => {
  let best = null;
  for (const { name, x, z } of CITY.areas) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < 1300 && (!best || d < best.d)) best = { name, d };
  }
  return best && best.name;
};

const routes = [];
for (let seed = from; seed <= to; seed++) {
  useCity(seed, kind);
  const plan = MAP.role.plan;
  const steps = MAP.route;
  const at = steps.findIndex((st) => st.node === plan.light);
  const out = at >= 0 ? steps[at].out : null;
  const turn = Object.keys(plan.out).find((t) => plan.out[t].id === out) || 'other';
  const len = new Map();
  const districts = new Set();
  for (const st of steps) {
    const e = MAP.edges[st.out];
    len.set(e.id, e.len);
    for (const f of [0.25, 0.75]) {
      const d = near(e.poly.at(e.len * f));
      if (d) districts.add(d);
    }
  }
  const tasks = steps.filter((st) => st.task).map((st) => st.task);
  const streets = new Set(steps.map((st) => MAP.edges[st.out].street));
  routes.push({
    seed,
    turn,
    area: MAP.info.plan.area,
    country: MAP.info.plan.country,
    frankfurt: MAP.info.plan.frankfurt || streets.has(CITY.frankfurt.street),
    autobahn: steps.some((st) => st.ab),
    min: MAP.info.route.min,
    km: MAP.info.route.km,
    order: MAP.info.route.tags.join(' '),
    tasks: tasks.join(' '),
    districts,
    len,
  });
  const r = routes.at(-1);
  console.log(
    `${String(seed).padStart(3)} a${MAP.info.attempt} ${turn.padEnd(5)} ${r.area.padEnd(20)} ${String(r.min).padStart(5)} min ` +
      `${String(r.km).padStart(5)} km${r.autobahn ? ' A3' : ''}${r.frankfurt ? ' B3' : ''}${r.country ? ' land' : ''}  ` +
      `[${[...districts].join(', ')}]`,
  );
}

const count = (key) => {
  const m = new Map();
  for (const r of routes) m.set(r[key], (m.get(r[key]) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`);
};
const shared = [];
for (let i = 0; i < routes.length; i++)
  for (let j = i + 1; j < routes.length; j++) {
    const a = routes[i].len;
    const b = routes[j].len;
    let common = 0;
    for (const [id, l] of a) if (b.has(id)) common += l;
    const sum = (m) => [...m.values()].reduce((s, v) => s + v, 0);
    shared.push(common / Math.min(sum(a), sum(b)));
    if (common / Math.min(sum(a), sum(b)) > 0.9)
      console.log(`seeds ${routes[i].seed} and ${routes[j].seed} share over 90 %`);
  }
shared.sort((a, b) => a - b);
const q = (f) => Math.round(shared[Math.min(shared.length - 1, Math.floor(f * shared.length))] * 100);
const all = new Set(routes.flatMap((r) => [...r.districts]));
console.log(`\n${routes.length} ${kind} routes`);
console.log('first turn:', count('turn').join(', '));
console.log('main district:', count('area').join(', '));
console.log(`districts driven through: ${all.size} of ${CITY.areas.length} (${[...all].join(', ')})`);
console.log(`different task orders: ${new Set(routes.map((r) => r.order)).size} of ${routes.length}`);
console.log(
  `Autobahn ${routes.filter((r) => r.autobahn).length}, B 3 towards Frankfurt ${routes.filter((r) => r.frankfurt).length}, ` +
    `country road after the left turn ${routes.filter((r) => r.country).length}`,
);
console.log(`shared length between two routes: median ${q(0.5)} %, 90 % ${q(0.9)} %, max ${q(1)} %`);
console.log(`route time: ${Math.min(...routes.map((r) => r.min))}–${Math.max(...routes.map((r) => r.min))} min`);
