import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(process.env.GLOWLANE_DIST || path.join(import.meta.dirname, '..', 'dist'));
const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find((p) => fs.existsSync(p));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};
const USAGE = `node tools/cityload.js [runs] [seed] [query]
  Opens the built game (dist/, npm run build first) in city mode, waits until the page is ready, starts an exam
  and waits for the first drive frame, then drives 30 s with the demonstration driver. Each run is done with a
  cold cache (new browser profile) and then with a warm cache (reload in the same profile). Prints the timeline
  (wall and main-thread CPU per phase), the bytes downloaded per phase and the CPU of the named load functions.`;

const NAMES = [
  'buildMap',
  'generateMap',
  'realLayout',
  'buildGraph',
  'genRoute',
  'planKerbs',
  'cornerFits',
  'liveCorners',
  'setCityGraph',
  'loadModels',
  'init3D',
  'buildWorld',
  'buildScenery',
  'sceneryBake',
  'cityStream',
  'streamInit',
  'streamSquares',
  'streamAdoptObjects',
  'mapRoads',
  'warmUp',
  'cityReady',
  'precompile',
  'streamUpdate',
  'startDrive',
  'startSimDrive',
  'trafficInit',
  'render',
  'json',
  '(garbage collector)',
];

const SENT = [];
export function serve(cache, root = ROOT) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end();
      return;
    }
    const st = fs.statSync(file);
    const tag = '"' + st.size + '-' + st.mtimeMs + '"';
    if (cache && req.headers['if-none-match'] === tag) {
      res.writeHead(304);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': cache ? 'max-age=600' : 'no-store',
      ETag: tag,
    });
    fs.createReadStream(file).pipe(res);
    res.on('finish', () => SENT.push({ url: rel, bytes: st.size, t: Date.now() }));
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () =>
      ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }),
    ),
  );
}

function inclusive(profile, from, to) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const out = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const all = new Map();
  let t = profile.startTime;
  let busy = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = profile.timeDeltas[i] / 1000;
    t += profile.timeDeltas[i];
    if (t < from || t > to) continue;
    let id = profile.samples[i];
    const leaf = byId.get(id).callFrame.functionName;
    if (leaf !== '(idle)' && leaf !== '(program)') busy += dt;
    const seen = new Set();
    const seenAll = new Set();
    while (id !== undefined) {
      const cf = byId.get(id).callFrame;
      const name = cf.functionName;
      if (!seen.has(name) && name in out) {
        out[name] += dt;
        seen.add(name);
      }
      const key = (name || '(anon)') + ' ' + cf.url.replace(/.*\//, '') + ':' + cf.lineNumber;
      if (!seenAll.has(key)) {
        seenAll.add(key);
        all.set(key, (all.get(key) || 0) + dt);
      }
      id = parent.get(id);
    }
  }
  const top = [...all.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, +(process.env.TOP || 0))
    .map(([k, v]) => k + ' ' + Math.round(v));
  return { busy, fns: out, top };
}

const kind = (url) => {
  if (/graph\.json/.test(url)) return 'graph';
  if (/index\.json/.test(url)) return 'index';
  if (/\/t_-?\d+_-?\d+\.bin/.test(url)) return 'tiles';
  if (/towns\//.test(url)) return 'town-other';
  if (/\.(m4a|mp3|ogg)/.test(url)) return 'audio';
  if (/\.(js)(\?|$)/.test(url)) return 'js';
  if (/\.(png|jpg|webp|svg)/.test(url)) return 'images';
  if (/\.(glb|gltf|bin)/.test(url)) return 'models';
  return 'other';
};

export const streetComplete = () =>
  !globalThis.completeStreet || document.documentElement.dataset.street === 'complete';

export async function openAndStart(page, address) {
  await page.goto(address);
  await page.waitForFunction(() => document.documentElement.dataset.boot === 'ready', null, {
    timeout: 600000,
    polling: 50,
  });
  const ready = await page.evaluate(() => {
    document.getElementById('consentNo')?.click();
    return performance.now();
  });
  await page.waitForFunction(streetComplete, null, { timeout: 600000, polling: 50 });
  return page.evaluate(async (ready) => {
    const t0 = performance.now();
    globalThis.startDrive('exam');
    const t1 = performance.now();
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const t2 = performance.now();
    const m = {};
    for (const e of performance.getEntriesByType('measure')) if (/^preload:/.test(e.name)) m[e.name] = e.duration;
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      ready,
      canStart: t0,
      startPressed: t0,
      startDriveDone: t1,
      firstFrame: t2,
      domLoaded: nav ? nav.domContentLoadedEventEnd : 0,
      measures: m,
      timeOrigin: performance.timeOrigin,
    };
  }, ready);
}

async function run(chrome, server, page, query, cold) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  if (cold) await cdp.send('Network.clearBrowserCache');
  const reqs = new Map();
  let doc = 0;
  cdp.on('Network.requestWillBeSent', (e) => {
    reqs.set(e.requestId, e.request.url);
    if (!doc && e.type === 'Document') doc = e.timestamp;
  });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');
  SENT.length = 0;
  const marks = await openAndStart(page, server.url + 'drive.html' + query);
  const drive = await page.evaluate(async () => {
    const { AP, apStart, P, SIM } = globalThis;
    if (!AP.on) apStart();
    P.hand = false;
    const t0 = performance.now();
    const x0 = P.x;
    const z0 = P.z;
    let path = 0;
    let px = P.x;
    let pz = P.z;
    let worst = 0;
    let idleAt = -1;
    let last = t0;
    let long = 0;
    let frames = 0;
    await new Promise((ok) => {
      const f = (now) => {
        const d = now - last;
        last = now;
        frames++;
        if (idleAt < 0 && globalThis.streamIdle && globalThis.streamIdle()) idleAt = Math.round(now - t0);
        path += Math.hypot(P.x - px, P.z - pz);
        px = P.x;
        pz = P.z;
        if (frames > 2) {
          worst = Math.max(worst, d);
          if (d > 50) long++;
        }
        if (now - t0 < 30000) requestAnimationFrame(f);
        else ok();
      };
      requestAnimationFrame(f);
    });
    const S = globalThis.STREAM;
    return {
      frames,
      worst: Math.round(worst),
      long,
      km: +(path / 1000).toFixed(2),
      away: Math.round(Math.hypot(P.x - x0, P.z - z0)),
      state: SIM.state,
      tiles: S && S.tiles ? S.tiles.size : 0,
      idle: globalThis.streamIdle ? globalThis.streamIdle() : null,
      idleAt,
    };
  });
  const { profile } = await cdp.send('Profiler.stop');
  await cdp.detach();
  const toUs = (ms) => doc * 1e6 + ms * 1000;
  const phases = [
    ['page until a drive can start', 0, marks.canStart],
    ['Start to first drive frame', marks.startPressed, marks.firstFrame],
    ['first 30 s of driving', marks.firstFrame, marks.firstFrame + 30000],
  ];
  const cpu = phases.map(([name, a, b]) => ({ name, ...inclusive(profile, toUs(a), toUs(b)) }));
  const bytes = phases.map(([name]) => ({ name, total: 0, by: {} }));
  const navMs = (l) => l.t - marks.timeOrigin;
  for (const l of SENT.splice(0)) {
    const at = navMs(l);
    if (at < 0) continue;
    const k = at <= marks.canStart ? 0 : at <= marks.firstFrame ? 1 : 2;
    bytes[k].total += l.bytes;
    const kk = kind(l.url);
    bytes[k].by[kk] = (bytes[k].by[kk] || 0) + l.bytes;
  }
  return { marks, drive, cpu, bytes };
}

function print(label, r) {
  const ms = (x) => Math.round(x);
  const kb = (x) => (x / 1024).toFixed(0) + ' KB';
  console.log(`\n== ${label} (load average ${os.loadavg()[0].toFixed(1)})`);
  console.log(
    'marks ms:',
    JSON.stringify({
      domLoaded: ms(r.marks.domLoaded),
      ready: ms(r.marks.ready),
      startDrive: ms(r.marks.startDriveDone - r.marks.startPressed),
      firstFrame: ms(r.marks.firstFrame),
      startToFrame: ms(r.marks.firstFrame - r.marks.startPressed),
    }),
  );
  console.log(
    'preload measures:',
    JSON.stringify(Object.fromEntries(Object.entries(r.marks.measures).map(([k, v]) => [k, ms(v)]))),
  );
  for (const [i, c] of r.cpu.entries()) {
    const f = Object.entries(c.fns)
      .filter(([, v]) => v >= 5)
      .map(([k, v]) => `${k} ${ms(v)}`)
      .join(', ');
    console.log(`${c.name}: CPU busy ${ms(c.busy)} ms; bytes ${kb(r.bytes[i].total)}`);
    console.log('   fns:', f);
    if (c.top.length) console.log('   top:\n     ' + c.top.join('\n     '));
    console.log(
      '   bytes:',
      Object.entries(r.bytes[i].by)
        .map(([k, v]) => `${k} ${kb(v)}`)
        .join(', '),
    );
  }
  console.log('drive 30 s:', JSON.stringify(r.drive));
}

async function main(args) {
  if (args[0] === 'help') {
    console.log(USAGE);
    return;
  }
  const runs = +(args[0] || 1);
  const seed = +(args[1] || 7);
  const query = args[2] || `?nointro&town=offenbach&city=1&route=exam&seed=${seed}&time=tag&weather=klar`;
  const server = await serve(true);
  const chrome = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
    ],
  });
  try {
    for (let i = 0; i < runs; i++) {
      const ctx = await chrome.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      print(`run ${i + 1} cold`, await run(chrome, server, page, query, true));
      print(`run ${i + 1} warm`, await run(chrome, server, page, query, false));
      if (errors.length) console.log('errors:', errors.slice(0, 5).join('\n'));
      await ctx.close();
    }
  } finally {
    await chrome.close();
    server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
