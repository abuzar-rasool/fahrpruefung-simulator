import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, openGame, serve } from '../test/helpers/browser.js';

export const VIEW_TOWNS = [
  { name: 'town-7', query: 'seed=7&town=auto' },
  { name: 'offenbach-7', query: 'seed=7&town=offenbach', real: true },
  { name: 'hanau-7', query: 'seed=7&town=hanau', real: true },
];
export const PERF_FILE = path.join(import.meta.dirname, '..', 'test', 'fingerprints', 'perf.json');
const SHOTS_DIR = process.env.GLOWLANE_SHOTS || path.join(os.homedir(), '.cache', 'glowlane', 'screens');
const GPU_MODE = ['webgpu', 'webgl2'].includes(process.env.GLOWLANE_GPU) ? process.env.GLOWLANE_GPU : null;
const PIXEL_STEP = 24;
const MAX_CHANGED = 0.01;

const USAGE = `npm run build first, then:
node tools/views.js shots [town…]         compare 6 views per town with the baselines in ${SHOTS_DIR}
node tools/views.js shots-write [town…]   take new baselines (set GLOWLANE_SHOTS to keep them somewhere else)
node tools/views.js bench [town…]         draw calls, triangles and GPU-synced frame time at the same views
node tools/views.js bench-write [town…]   write the bench numbers to test/fingerprints/perf.json
GLOWLANE_GPU=webgpu (or webgl2) runs the views with the trial WebGPURenderer (?gpu=…); bench then compares, never writes.
shots fix the traffic density (SIM.opt.dens '1') and freeze performance.now, so wind and leaves stand still:
two runs of the same build give the same pictures. bench keeps the real clock.
towns: ${VIEW_TOWNS.map((t) => t.name).join(', ')}`;

async function openTown(chrome, url, town, still) {
  const game = await openGame(
    chrome,
    url,
    `?debug&nointro&time=tag&weather=klar&${town.query}${GPU_MODE ? '&gpu=' + GPU_MODE : ''}`,
  );
  const count = await game.page.evaluate((still) => {
    document.getElementById('consentNo')?.click();
    const { SIM, MAP, TR, startDrive, mulberry32, setRng } = globalThis;
    SIM.opt.voice = SIM.opt.sound = false;
    SIM.opt.time = 'tag';
    SIM.opt.weather = 'klar';
    SIM.opt.dens = '1';
    Math.random = mulberry32(77);
    const WallDate = Date;
    const fixed = new WallDate('2026-06-01T10:00:00').getTime();
    globalThis.Date = class extends WallDate {
      constructor(...args) {
        super(...(args.length ? args : [fixed]));
      }
      static now() {
        return fixed;
      }
    };
    startDrive('free');
    setRng(mulberry32(77));
    SIM.state = 'pause';
    TR.veh.length = 0;
    TR.ab.length = 0;
    TR.peds.length = 0;
    const views = [{ edge: null }];
    const steps = MAP.route.filter((st) => !st.ab && MAP.edges[st.out] && MAP.nodes[st.node]);
    for (let k = 1; k < 6; k++) {
      const st = steps[Math.floor((k * steps.length) / 6)];
      views.push({ node: st.node, edge: st.out });
    }
    globalThis.VIEWS = views;
    globalThis.START_POSE = { x: globalThis.P.x, z: globalThis.P.z, h: globalThis.P.h };
    if (still) performance.now = () => 1e6;
    return views.length;
  }, still);
  return { ...game, count };
}

async function showView(page, i) {
  return page.evaluate((i) => {
    const { MAP, P, playerReset, render } = globalThis;
    const view = globalThis.VIEWS[i];
    if (!view.edge) {
      const s = globalThis.START_POSE;
      playerReset(s.x, s.z, s.h, 0);
    } else {
      const e = MAP.edges[view.edge];
      const lane = e.lane[e.na.id === view.node ? 0 : 1];
      const at = lane.at(Math.min(30, lane.len * 0.4));
      playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
    }
    P.lookYaw = 0;
    P.lookPitch = 0;
    globalThis.cockpit.dash.t = 0;
    for (let f = 0; f < 4; f++) render();
    return { view: view.edge ? view.node + '>' + view.edge : 'start', x: Math.round(P.x), z: Math.round(P.z) };
  }, i);
}

function measure(page) {
  return page.evaluate(async () => {
    const { renderer, render } = globalThis;
    const webgpu = !!renderer.isWebGPURenderer;
    const backend = webgpu ? renderer.backend : null;
    const gl = webgpu ? backend.gl : renderer.getContext();
    let gpu = 'unknown';
    if (backend && backend.isWebGPUBackend) {
      const info = backend.adapter && backend.adapter.info;
      gpu = 'WebGPU ' + (info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') : '');
    } else if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu =
        (webgpu ? 'WebGL2 backend ' : '') +
        (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    }
    const pixel = new Uint8Array(4);
    const times = [];
    const cpu = [];
    const frame = globalThis.requestAnimationFrame;
    const held = [];
    globalThis.requestAnimationFrame = (f) => held.push(f);
    renderer.info.autoReset = false;
    let calls = 0;
    let triangles = 0;
    try {
      for (let f = 0; f < 70; f++) {
        renderer.info.reset();
        if (webgpu) renderer._nodes.nodeFrame.update();
        const t0 = performance.now();
        render();
        const t1 = performance.now();
        if (backend && backend.isWebGPUBackend) await backend.device.queue.onSubmittedWorkDone();
        else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (f < 10) continue;
        times.push(performance.now() - t0);
        cpu.push(t1 - t0);
        calls = Math.max(calls, webgpu ? renderer.info.render.drawCalls : renderer.info.render.calls);
        triangles = Math.max(triangles, renderer.info.render.triangles);
      }
    } finally {
      renderer.info.autoReset = true;
      globalThis.requestAnimationFrame = frame;
      for (const f of held) frame(f);
    }
    times.sort((a, b) => a - b);
    cpu.sort((a, b) => a - b);
    return {
      gpu,
      calls,
      triangles,
      medianMs: +times[times.length >> 1].toFixed(2),
      p95Ms: +times[Math.ceil(times.length * 0.95) - 1].toFixed(2),
      cpuMs: +cpu[cpu.length >> 1].toFixed(2),
      textures: renderer.info.memory.textures,
      geometries: renderer.info.memory.geometries,
    };
  });
}

async function pixelDiff(chrome, before, after) {
  const page = await chrome.newPage();
  try {
    return await page.evaluate(
      async ({ before, after, step }) => {
        const load = (b64) =>
          new Promise((ok, fail) => {
            const img = new Image();
            img.onload = () => ok(img);
            img.onerror = fail;
            img.src = 'data:image/png;base64,' + b64;
          });
        const [a, b] = await Promise.all([load(before), load(after)]);
        if (a.width !== b.width || a.height !== b.height) return { changed: 1, size: true };
        const read = (img) => {
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          return { c, g, d: g.getImageData(0, 0, c.width, c.height) };
        };
        const A = read(a);
        const B = read(b);
        const out = A.g.createImageData(A.c.width, A.c.height);
        let changed = 0;
        for (let i = 0; i < A.d.data.length; i += 4) {
          const d = Math.max(
            Math.abs(A.d.data[i] - B.d.data[i]),
            Math.abs(A.d.data[i + 1] - B.d.data[i + 1]),
            Math.abs(A.d.data[i + 2] - B.d.data[i + 2]),
          );
          const hit = d > step;
          if (hit) changed++;
          out.data[i] = hit ? 255 : B.d.data[i] * 0.3;
          out.data[i + 1] = hit ? 0 : B.d.data[i + 1] * 0.3;
          out.data[i + 2] = hit ? 0 : B.d.data[i + 2] * 0.3;
          out.data[i + 3] = 255;
        }
        A.g.putImageData(out, 0, 0);
        return { changed: changed / (A.d.data.length / 4), diff: A.c.toDataURL('image/png').split(',')[1] };
      },
      { before: before.toString('base64'), after: after.toString('base64'), step: PIXEL_STEP },
    );
  } finally {
    await page.close();
  }
}

async function eachView(towns, visit, still) {
  const server = await serve(process.env.GLOWLANE_DIST);
  const chrome = await browser(GPU_MODE ? ['--enable-unsafe-webgpu'] : []);
  try {
    for (const town of towns) {
      const game = await openTown(chrome, server.url, town, still);
      try {
        for (let i = 0; i < game.count; i++) await visit(town, i, await showView(game.page, i), game.page, chrome);
        if (game.errors.length || game.failed.length) throw new Error([...game.errors, ...game.failed].join('\n'));
      } finally {
        await game.page.context().close();
      }
    }
  } finally {
    await chrome.close();
    server.close();
  }
}

async function shots(towns, write) {
  const bad = [];
  await eachView(
    towns,
    async (town, i, where, page, chrome) => {
      const file = path.join(SHOTS_DIR, `${town.name}-${i}.png`);
      const image = await page.screenshot({ animations: 'disabled', timeout: 60000 });
      const line = `${town.name} ${i} ${where.view} (${where.x}, ${where.z})`;
      if (write || !fs.existsSync(file)) {
        fs.mkdirSync(SHOTS_DIR, { recursive: true });
        fs.writeFileSync(file, image);
        console.log(line, write ? 'written' : 'new baseline');
        return;
      }
      const result = await pixelDiff(chrome, fs.readFileSync(file), image);
      const share = (result.changed * 100).toFixed(2) + ' % changed';
      if (result.changed <= MAX_CHANGED) {
        console.log(line, 'ok', share);
        return;
      }
      const stem = path.join(SHOTS_DIR, `${town.name}-${i}`);
      fs.writeFileSync(stem + '.new.png', image);
      if (result.diff) fs.writeFileSync(stem + '.diff.png', Buffer.from(result.diff, 'base64'));
      console.log(line, 'DIFFERS', share, '→', stem + '.diff.png');
      bad.push({ town, line });
    },
    true,
  );
  const real = bad.filter((b) => b.town.real).length;
  if (bad.length > real) process.exitCode = 1;
  if (real) console.log(`${real} real-town view(s) differ: informational, real-town data changes on other branches`);
}

async function bench(towns, write) {
  if (write && GPU_MODE) throw new Error('bench-write keeps WebGLRenderer numbers only; unset GLOWLANE_GPU');
  const rows = [];
  await eachView(towns, async (town, i, where, page) => {
    const row = { town: town.name, view: i, at: where.view, ...(await measure(page)) };
    console.log(JSON.stringify(row));
    rows.push(row);
  });
  const old = fs.existsSync(PERF_FILE) ? JSON.parse(fs.readFileSync(PERF_FILE, 'utf8')) : { rows: [] };
  if (write) {
    const kept = old.rows.filter((r) => !towns.some((t) => t.name === r.town));
    const all = [...kept, ...rows].sort((a, b) => a.town.localeCompare(b.town) || a.view - b.view);
    fs.writeFileSync(
      PERF_FILE,
      JSON.stringify({ date: new Date().toISOString().slice(0, 10), rows: all }, null, 2) + '\n',
    );
    console.log('written', PERF_FILE);
    return;
  }
  for (const row of rows) {
    const base = old.rows.find((r) => r.town === row.town && r.view === row.view);
    if (!base) continue;
    const pct = (a, b) => (b ? (((a - b) / b) * 100).toFixed(0) + ' %' : '-');
    console.log(
      `${row.town} ${row.view}: calls ${base.calls}→${row.calls} (${pct(row.calls, base.calls)}), ` +
        `triangles ${pct(row.triangles, base.triangles)}, median ${base.medianMs}→${row.medianMs} ms`,
    );
  }
}

const [command, ...names] = process.argv.slice(2);
const towns = names.length ? VIEW_TOWNS.filter((t) => names.includes(t.name)) : VIEW_TOWNS;
if (command === 'shots' || command === 'shots-write') await shots(towns, command === 'shots-write');
else if (command === 'bench' || command === 'bench-write') await bench(towns, command === 'bench-write');
else {
  console.log(USAGE);
  process.exitCode = 2;
}
