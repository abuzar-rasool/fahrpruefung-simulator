import { decodeBuildingTile } from '../core/tiles.js';
import { Poly } from '../core/util.js';

const el = (s) => document.querySelector(s);
const id = new URLSearchParams(location.search).get('district') || 'offenbach-zentrum';
const base = './generated/' + id + '/';
async function file(name) {
  const r = await fetch(base + name);
  if (!r.ok) throw new Error(name + ' unavailable');
  return name.endsWith('.bin') ? decodeBuildingTile(new Uint8Array(await r.arrayBuffer())) : r.json();
}
async function load() {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid district');
  const [graph, index, report, audit] = await Promise.all(
    ['graph', 'index', 'report', 'validation'].map((k) => file(k + '.json')),
  );
  const { graphToOsm: alignment, streetNames } = audit.roads;
  el('h1').textContent = graph.en;
  el('#subtitle').textContent =
    report.km + ' km of roads · ' + report.buildings.toLocaleString('en') + ' building parts';
  el('#credit').textContent = graph.attribution;
  el('#raw').href = base + 'validation.json';
  el('#drive').href = report.simulator + '&activity=crossing';
  for (const [label, value] of [
    ['within 3 m of OSM', alignment.within3Percent + '%'],
    ['road overlaps', report.roadConflicts],
    ['matched shops', report.matchedShops + ' / ' + report.namedShops],
    ['LoD2 parts', (report.heights.lod2 || 0).toLocaleString('en')],
  ]) {
    const metric = document.createElement('span');
    const strong = document.createElement('b');
    strong.textContent = value;
    metric.append(strong, label);
    el('#stats').append(metric);
  }
  const limit = graph.outline[0].reduce((most, v) => Math.max(most, Math.abs(v)), 0) * 1.07;
  const ctx = el('canvas').getContext('2d');
  ctx.translate(925, 925);
  ctx.scale(925 / limit, 925 / limit);
  const edges = graph.edges.map(([a, b, kind, f, v, name, sh]) => {
    const p = [...graph.nodes[a].slice(0, 2), ...sh, ...graph.nodes[b].slice(0, 2)];
    const poly = new Poly(Array.from({ length: p.length / 2 }, (_, i) => ({ x: p[2 * i], z: p[2 * i + 1] })));
    return { poly, street: graph.names[name], kind, oneway: !!(f & 1) };
  });
  const draw = async () => {
    for (let n = 0; n < index.buildings.tiles.length; n += 8) {
      const tiles = await Promise.all(
        index.buildings.tiles.slice(n, n + 8).map(([i, j]) => file('t_' + i + '_' + j + '.bin')),
      );
      ctx.fillStyle = '#455f70';
      for (const t of tiles)
        for (const [, [x, z], , roofs] of t.parts)
          for (const r of roofs) {
            ctx.beginPath();
            for (let k = 0; k < r.length; k += 3) ctx.lineTo(x + r[k] / 10, z + r[k + 2] / 10);
            ctx.fill();
          }
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const { poly, kind } of edges) {
      ctx.strokeStyle = kind === 'main' ? '#d4e4eb' : '#90aabb';
      ctx.lineWidth = kind === 'main' ? 7 : 3;
      ctx.beginPath();
      for (const p of poly.p) ctx.lineTo(p.x, p.z);
      ctx.stroke();
    }
  };
  function camera(row) {
    const entries = edges.filter((e) => e.street === row.street);
    const { e, q } = (entries.length ? entries : edges)
      .map((e) => ({ e, q: e.poly.project(row.x, row.z) }))
      .sort((a, b) => a.q.dist - b.q.dist)[0];
    const sign = e.oneway || q.s >= e.poly.len / 2 ? 1 : -1;
    const p = e.poly.at(Math.max(0, Math.min(e.poly.len, q.s - sign * 22)));
    return (
      report.simulator +
      '=' +
      [p.x, p.z, Math.atan2(row.z - p.z, row.x - p.x), 0.095].map((v) => v.toFixed(3)).join(',') +
      '&time=tag&weather=klar'
    );
  }
  const blocked = Object.entries(graph.walkBlocks || {}).flatMap(([key, ranges]) => {
    const e = edges[Number(key.slice(1))];
    if (!e) return [];
    const spans = [];
    for (const [side, a, b] of ranges.sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
      const prev = spans.at(-1);
      if (prev && prev[0] === side && a <= prev[2]) prev[2] = Math.max(prev[2], b);
      else spans.push([side, a, b]);
    }
    return spans.map(([sd, a, b]) => {
      const q = e.poly.at((a + b) / 2);
      return { street: e.street, x: q.x - 4 * sd * q.dz, z: q.z + 4 * sd * q.dx, label: (b - a).toFixed(1) + ' m' };
    });
  });
  const layers = [
    [
      'Roads',
      alignment.review,
      '#ffb456',
      'Peak distance to the nearest mapped road centreline on each flagged edge. ' +
        streetNames.onlyInOsm.length +
        ' OSM names are missing.',
    ],
    [
      'Buildings',
      audit.clearance.adjustments,
      '#74edc1',
      'Ground floors reshaped or omitted for road clearance. Upper floors can span a road.',
    ],
    [
      'Footpaths',
      blocked,
      '#adc4ff',
      report.pavementOnly +
        ' building parts touch pavement. Markers show sections excluded from ambient walking routes.',
    ],
  ];
  for (const [name, rows, color, caption] of layers) {
    const button = document.createElement('button');
    button.textContent = name;
    el('nav').append(button);
    button.onclick = () => {
      for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-pressed', String(b === button));
      el('#caption').textContent = caption + ' Select a location to open street view.';
      el('#rows').replaceChildren();
      for (const a of document.querySelectorAll('#map a')) a.remove();
      const map = el('#map');
      const width = map.clientWidth;
      const used = [];
      rows.forEach((row, i) => {
        const link = document.createElement('a');
        const pin = document.createElement('a');
        link.href = pin.href = camera(row);
        const info = document.createElement('small');
        info.textContent =
          (row.label || (row.peak != null ? row.peak + ' m' : row.action === 'omit' ? 'Omitted' : 'Adjusted')) + ' ↗';
        const num = document.createElement('span');
        num.textContent = pin.textContent = String(i + 1);
        pin.style.left = 50 + (row.x * 50) / limit + '%';
        pin.style.top = 50 + (row.z * 50) / limit + '%';
        pin.style.background = num.style.borderBottomColor = color;
        num.style.borderBottomStyle = 'solid';
        link.append(num, row.street || 'Unnamed road', info);
        pin.title = i + 1 + ' · ' + (row.street || 'Unnamed road') + ' · ' + info.textContent;
        pin.setAttribute('aria-label', pin.title);
        const compact =
          rows.length > 40 || used.some((p) => (Math.hypot(p.x - row.x, p.z - row.z) * width) / (2 * limit) < 26);
        if (compact) pin.classList.add('dot');
        used.push(row);
        for (const [a, b] of [
          [pin, link],
          [link, pin],
        ]) {
          a.onmouseenter = () => {
            b.classList.add('hot');
            if (a === pin)
              el('#rows').scrollTop = link.offsetTop - el('#rows').offsetTop - el('#rows').clientHeight / 2;
          };
          a.onmouseleave = () => b.classList.remove('hot');
        }
        el('#rows').append(link);
        el('#map').append(pin);
      });
    };
  }
  el('nav button').click();
  await draw();
}
load().catch((err) => {
  el('h1').textContent = 'District unavailable';
  el('#subtitle').textContent = err.message + ' · Build the district with npm run city:generate.';
});
