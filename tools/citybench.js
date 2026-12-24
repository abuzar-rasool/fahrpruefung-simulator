import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { openGame, serve } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const DEV = path.join(ROOT, 'dist-dev');
const OUT = process.env.GLOWLANE_CITY || path.join(os.homedir(), '.cache', 'glowlane', 'city');
const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find((p) => fs.existsSync(p));

const USAGE = `node tools/citybench.js <command>
  build              build the city dev page into dist-dev/ (vite.city.config.js)
  bench [runs] [frames] [starts…]  drive the city route at 60 km/h (default: from 0, 2.5 and 5 km, 3600 frames)
  shots              compare the box town (npm run build first) with the streamed city at the same poses
                     and take one view outside the box; PNGs in ${OUT}
  game-shots         the real game (npm run build first): box mode and city mode at the same poses (0: the start,
                     1: a street, 2: the start pose turned round, 3: the start pose looking towards the flags), plus three A 3 bridge views in city exam mode
  game-plates        close-ups of a street-name plate and a supplementary plate at 8 m and 15 m, box and city
  game-bench [secs]  the real game in city mode and box mode: the demonstration driver drives the exam route
                     with traffic, cockpit, mirrors and sky; calls and triangles of the main view and each mirror,
                     frame times with GPU sync; always with WebGL (compare versions with npm run test:speed)`;

function launch() {
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
      '--js-flags=--expose-gc',
      '--enable-precise-memory-info',
    ],
  });
}

async function cityPage(chrome, url, query, size = { width: 1280, height: 800 }) {
  const page = await (await chrome.newContext({ viewport: size })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && !/favicon/.test(r.url()) && errors.push(r.status() + ' ' + r.url()));
  await page.goto(url + 'dev/city.html?' + query);
  await page.waitForFunction(() => window.CITY && (window.CITY.done || window.CITY.error), null, {
    timeout: 900000,
    polling: 500,
  });
  const err = await page.evaluate(() => window.CITY.error);
  if (err || errors.length) throw new Error((err || '') + errors.join('\n'));
  return page;
}

function build() {
  execFileSync('npx', ['vite', 'build', '--config', 'vite.city.config.js', '--logLevel', 'warn'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

async function bench(runs, frames = 3600, starts = [0, 2500, 5000]) {
  if (!fs.existsSync(DEV)) build();
  const server = await serve(DEV);
  const chrome = await launch();
  try {
    for (let r = 0; r < runs; r++)
      for (const s of starts) {
        const page = await cityPage(chrome, server.url, `bench&s=${s}&frames=${frames}`);
        const out = await page.evaluate(() => window.CITY.bench);
        console.log(JSON.stringify({ run: r + 1, start: s, ...out }));
        await page.context().close();
      }
  } finally {
    await chrome.close();
    server.close();
  }
}

async function boxPoses(chrome, url) {
  const game = await openGame(chrome, url, '?debug&nointro&time=tag&weather=klar&seed=7&town=offenbach');
  const poses = await game.page.evaluate(() => {
    const { MAP, P, startDrive } = globalThis;
    document.getElementById('consentNo')?.click();
    startDrive('free');
    const out = [{ x: P.x, z: P.z, h: P.h }];
    const steps = MAP.route.filter((st) => MAP.edges[st.out] && MAP.nodes[st.node]);
    const st = steps[Math.floor(steps.length / 6)];
    const e = MAP.edges[st.out];
    const lane = e.lane[e.na.id === st.node ? 0 : 1];
    const at = lane.at(Math.min(30, lane.len * 0.4));
    out.push({ x: at.x, z: at.z, h: Math.atan2(at.dz, at.dx) });
    return out;
  });
  await game.page.context().close();
  return poses;
}

async function shots() {
  if (!fs.existsSync(DEV)) build();
  fs.mkdirSync(OUT, { recursive: true });
  const dev = await serve(DEV);
  const dist = await serve();
  const chrome = await launch();
  try {
    const poses = await boxPoses(chrome, dist.url);
    for (const [k, p] of poses.entries()) {
      const game = await openGame(chrome, dist.url, '?debug&nointro&time=tag&weather=klar&seed=7&town=offenbach');
      await game.page.evaluate((p) => {
        const { P, playerReset, render, startDrive, SIM, TR } = globalThis;
        document.getElementById('consentNo')?.click();
        startDrive('free');
        SIM.state = 'pause';
        TR.veh.length = 0;
        TR.peds.length = 0;
        playerReset(p.x, p.z, p.h, 0);
        P.lookYaw = 0;
        P.lookPitch = 0;
        for (let f = 0; f < 4; f++) render();
      }, p);
      await game.page.screenshot({ path: path.join(OUT, `box-${k}.png`) });
      await game.page.context().close();
      const page = await cityPage(chrome, dev.url, `at=${p.x.toFixed(2)},${p.z.toFixed(2)},${p.h.toFixed(4)}`);
      await page.screenshot({ path: path.join(OUT, `city-${k}.png`) });
      console.log(
        `view ${k} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}):`,
        JSON.stringify(await page.evaluate(() => window.CITY.view)),
      );
      await page.context().close();
    }
    const page = await cityPage(chrome, dev.url, 's=4200');
    await page.screenshot({ path: path.join(OUT, 'city-outside.png') });
    console.log('outside the box:', JSON.stringify(await page.evaluate(() => window.CITY.view)));
    await page.context().close();
  } finally {
    await chrome.close();
    dev.close();
    dist.close();
  }
  console.log('PNGs in', OUT);
}

const GAME = '?debug&nointro&mute&time=tag&weather=klar&seed=7&town=offenbach';

function gpuMeter() {
  const G = WebGL2RenderingContext.prototype;
  const SIZE = {
    0x8058: 4,
    0x8051: 3,
    0x881a: 8,
    0x8814: 16,
    0x881b: 6,
    0x8815: 12,
    0x81a6: 4,
    0x8cac: 4,
    0x88f0: 4,
    0x81a5: 2,
    0x8229: 1,
    0x822b: 2,
    0x8c43: 4,
    0x822d: 2,
    0x822e: 4,
    0x822f: 4,
    0x8230: 8,
    0x1908: 4,
    0x1907: 3,
    0x1909: 1,
    0x190a: 2,
    0x1906: 1,
    0x1903: 1,
    0x8227: 2,
    0x8d62: 2,
    0x8056: 2,
    0x8057: 2,
    0x8c3a: 4,
    0x8c3d: 4,
    0x906f: 4,
  };
  const TYPE = { 0x1406: 4, 0x140b: 2, 0x8d61: 2, 0x1405: 4, 0x1403: 2, 0x84fa: 4 };
  const UNSIZED = new Set([0x1908, 0x1907, 0x1909, 0x190a, 0x1902, 0x84f9]);
  const px = (internal, type) => {
    if (UNSIZED.has(internal)) {
      const comps = { 0x1908: 4, 0x1907: 3, 0x1909: 1, 0x190a: 2, 0x1902: 1, 0x84f9: 1 }[internal];
      return comps * (TYPE[type] || 1);
    }
    return SIZE[internal] || 4;
  };
  const M = { tex: new Map(), buf: new Map(), rb: new Map() };
  const state = new WeakMap();
  const st = (gl) => {
    if (!state.has(gl)) state.set(gl, { unit: 0, tex: {}, buf: {}, rb: null });
    return state.get(gl);
  };
  const wrap = (name, after) => {
    const f = G[name];
    G[name] = function (...a) {
      const r = f.apply(this, a);
      after(this, a, r);
      return r;
    };
  };
  const bound = (gl, target) => {
    const T = target >= 0x8515 && target <= 0x851a ? 0x8513 : target;
    return st(gl).tex[st(gl).unit + ':' + T];
  };
  const desc = new WeakMap();
  const put = (tex, key, bytes, what) => {
    if (!tex) return;
    if (!M.tex.has(tex)) M.tex.set(tex, new Map());
    M.tex.get(tex).set(key, bytes);
    if (what && !desc.has(tex)) desc.set(tex, what);
  };
  wrap('activeTexture', (gl, [u]) => (st(gl).unit = u));
  wrap('bindTexture', (gl, [t, tex]) => (st(gl).tex[st(gl).unit + ':' + t] = tex));
  wrap('deleteTexture', (gl, [tex]) => M.tex.delete(tex));
  wrap('texImage2D', (gl, a) => {
    const [target, level, internal] = a;
    let w;
    let h;
    let type;
    if (a.length >= 8) [w, h, type] = [a[3], a[4], a[7]];
    else [w, h, type] = [a[5].width || a[5].videoWidth, a[5].height || a[5].videoHeight, a[4]];
    put(bound(gl, target), target + ':' + level, w * h * px(internal, type), w + 'x' + h + ' ' + internal.toString(16));
  });
  wrap('texImage3D', (gl, a) => {
    const [target, level, internal, w, h, d] = a;
    put(bound(gl, target), target + ':' + level, w * h * d * px(internal, a[8]));
  });
  wrap('texStorage2D', (gl, [target, levels, internal, w, h]) => {
    let n = 0;
    for (let l = 0; l < levels; l++) n += Math.max(1, w >> l) * Math.max(1, h >> l);
    put(
      bound(gl, target),
      'storage',
      n * px(internal) * (target === 0x8513 ? 6 : 1),
      w + 'x' + h + ' ' + internal.toString(16) + ' L' + levels,
    );
  });
  wrap('texStorage3D', (gl, [target, levels, internal, w, h, d]) => {
    let n = 0;
    for (let l = 0; l < levels; l++) n += Math.max(1, w >> l) * Math.max(1, h >> l) * d;
    put(bound(gl, target), 'storage', n * px(internal));
  });
  wrap('compressedTexImage2D', (gl, a) => put(bound(gl, a[0]), a[0] + ':' + a[1], a[6].byteLength));
  wrap('generateMipmap', (gl, [target]) => {
    const tex = bound(gl, target);
    const m = tex && M.tex.get(tex);
    if (!m) return;
    let base = 0;
    for (const [k, v] of m) if (k.endsWith(':0')) base += v;
    m.set('mips', base / 3);
  });
  wrap('bindBuffer', (gl, [t, b]) => (st(gl).buf[t] = b));
  wrap('bufferData', (gl, [t, d]) => {
    const b = st(gl).buf[t];
    if (b) M.buf.set(b, typeof d === 'number' ? d : d.byteLength);
  });
  wrap('deleteBuffer', (gl, [b]) => M.buf.delete(b));
  wrap('bindRenderbuffer', (gl, [, rb]) => (st(gl).rb = rb));
  wrap('renderbufferStorage', (gl, [, internal, w, h]) => M.rb.set(st(gl).rb, w * h * px(internal)));
  wrap('renderbufferStorageMultisample', (gl, [, s, internal, w, h]) =>
    M.rb.set(st(gl).rb, w * h * px(internal) * Math.max(1, s)),
  );
  wrap('deleteRenderbuffer', (gl, [rb]) => M.rb.delete(rb));
  globalThis.gpuMemory = (labelOf = () => null) => {
    const mb = (n) => +(n / 1e6).toFixed(1);
    let t = 0;
    const big = [];
    for (const [tex, m] of M.tex) {
      let n = 0;
      for (const v of m.values()) n += v;
      t += n;
      big.push([n, (desc.get(tex) || '?') + ' ' + (labelOf(tex) || '')]);
    }
    let b = 0;
    for (const v of M.buf.values()) b += v;
    let r = 0;
    for (const v of M.rb.values()) r += v;
    big.sort((x, y) => y[0] - x[0]);
    return {
      totalMB: mb(t + b + r),
      texturesMB: mb(t),
      textures: M.tex.size,
      biggest: big.filter(([n]) => n > 4e6).map(([n, d]) => mb(n) + ' MB ' + d),
      buffersMB: mb(b),
      buffers: M.buf.size,
      renderbuffersMB: mb(r),
    };
  };
}

async function gamePage(chrome, url, city, meter = false, route = '') {
  const game = await openGame(chrome, url, GAME + (city ? '&city=1' : '') + route, meter ? gpuMeter : null);
  const { page } = game;
  await page.evaluate(() => document.getElementById('consentNo')?.click());
  if (city)
    await page.waitForFunction(() => globalThis.STREAM && globalThis.STREAM.on && globalThis.streamIdle(), null, {
      timeout: 300000,
      polling: 500,
    });
  return game;
}

async function placeAndShoot(page, pose, file) {
  const out = await page.evaluate(async (p) => {
    const { P, playerReset, render, startDrive, SIM, TR, cityReady } = globalThis;
    if (!globalThis.STARTED) {
      startDrive('free');
      globalThis.STARTED = true;
    }
    SIM.state = 'pause';
    TR.veh.length = 0;
    TR.peds.length = 0;
    if (p) {
      playerReset(p.x, p.z, p.h, 0);
      if (p.edge) {
        const e = globalThis.MAP.edges[p.edge];
        P.loc = { e, ...e.poly.project(p.x, p.z) };
      }
    }
    P.lookYaw = (p && p.look) || 0;
    P.lookPitch = 0;
    if (globalThis.MAP.info.city) render();
    if (cityReady) await cityReady(120000);
    for (let f = 0; f < 6; f++) render();
    return { x: P.x, z: P.z, h: P.h };
  }, pose);
  await page.screenshot({ path: file });
  return out;
}

async function gameShots() {
  fs.mkdirSync(OUT, { recursive: true });
  const dist = await serve();
  const chrome = await launch();
  try {
    const box = await gamePage(chrome, dist.url, false);
    const start = await placeAndShoot(box.page, null, path.join(OUT, 'game-box-0.png'));
    const street = { x: 293.99, z: -13.4, h: 0 };
    street.h = await box.page.evaluate(() => {
      const { MAP } = globalThis;
      const e = MAP.edges.q121;
      return e ? Math.atan2(e.lane[1].at(30).dz, e.lane[1].at(30).dx) : 0;
    });
    const p1 = await placeAndShoot(box.page, street, path.join(OUT, 'game-box-1.png'));
    const back = { ...start, h: start.h + Math.PI };
    await placeAndShoot(box.page, back, path.join(OUT, 'game-box-2.png'));
    const flags = { ...start, look: Number(process.env.LOOK || 1) };
    await placeAndShoot(box.page, flags, path.join(OUT, 'game-box-3.png'));
    await box.page.context().close();
    const city = await gamePage(chrome, dist.url, true, false, '&route=exam');
    await placeAndShoot(city.page, start, path.join(OUT, 'game-city-0.png'));
    await placeAndShoot(city.page, p1, path.join(OUT, 'game-city-1.png'));
    await placeAndShoot(city.page, back, path.join(OUT, 'game-city-2.png'));
    await placeAndShoot(city.page, flags, path.join(OUT, 'game-city-3.png'));
    const bridges = await city.page.evaluate(() => {
      const { MAP, CW } = globalThis;
      const poses = [];
      for (const e of MAP.edgeList)
        for (const [a, b, level] of e.levels || []) {
          if (level <= 0) continue;
          const s = (a + b) / 2;
          const q = e.poly.at(s);
          const f = CW.local(q.x, q.z);
          if (f.s < CW.exits['52'] || f.s > CW.exits['53'] || Math.abs(f.d) > 25) continue;
          if (CW.chain.includes(e.id) || e.street === 'Waldstraße') {
            const d = e.oneway ? 0 : e.lw / 2;
            poses.push({
              name: 'deck-' + e.id,
              edge: e.id,
              x: q.x - q.dz * d,
              z: q.z + q.dx * d,
              h: Math.atan2(q.dz, q.dx),
            });
          }
          if (e.street === 'Dietzenbacher Straße') {
            const at = f.s - 40;
            poses.push({
              name: 'under-' + e.id,
              edge: CW.edgeAt(at).id,
              ...CW.world(at, CW.laneE[0]),
              h: CW.worldHeading(at, 0),
            });
          }
        }
      return poses;
    });
    if (bridges.length < 3) throw new Error('Missing A 3 bridge viewpoints');
    for (const pose of bridges) await placeAndShoot(city.page, pose, path.join(OUT, 'a3-' + pose.name + '.png'));
    console.log('errors', JSON.stringify(city.errors.slice(0, 5)));
    await city.page.context().close();
  } finally {
    await chrome.close();
    dist.close();
  }
  console.log('PNGs in', OUT, '(game-box-0…3, game-city-0…3, a3-*)');
}

function selfTimes(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, k) => {
    const n = byId.get(id);
    const f = n.callFrame;
    const key = (f.functionName || '(anon)') + ' ' + (f.url || '').split('/').pop() + ':' + f.lineNumber;
    self.set(key, (self.get(key) || 0) + (dt[k] || 0));
  });
  const total = [...self.values()].reduce((a, v) => a + v, 0);
  return [...self.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([k, v]) => k + ' ' + ((100 * v) / total).toFixed(1) + '%');
}

async function gamePlates() {
  fs.mkdirSync(OUT, { recursive: true });
  const dist = await serve();
  const chrome = await launch();
  const shots = [];
  try {
    for (const city of [false, true]) {
      const game = await gamePage(chrome, dist.url, city);
      for (const [kind, re] of [
        ['sn', '^sn:'],
        ['zz', '^zz'],
      ])
        for (const d of [8, 15]) {
          const at = await game.page.evaluate(
            async ([re, d]) => {
              const { W3, P, playerReset, render, startDrive, SIM, TR, cityReady } = globalThis;
              if (!globalThis.STARTED) {
                startDrive('free');
                globalThis.STARTED = true;
              }
              SIM.state = 'pause';
              TR.veh.length = 0;
              const s = W3.signAt((t) => new RegExp(re).test(t));
              if (!s) return null;
              const n = Math.hypot(s.nx, s.nz) || 1;
              const [nx, nz] = [s.nx / n, s.nz / n];
              playerReset(s.x - nx * d, s.z - nz * d, Math.atan2(nz, nx), 0);
              P.lookYaw = 0;
              P.lookPitch = 0.12;
              if (cityReady) await cityReady(120000);
              for (let f = 0; f < 6; f++) render();
              return s.type;
            },
            [re, d],
          );
          if (!at) continue;
          const file = path.join(OUT, `plate-${city ? 'city' : 'box'}-${kind}-${d}m.png`);
          await game.page.screenshot({ path: file });
          shots.push(file + ' ' + at);
        }
      await game.page.context().close();
    }
  } finally {
    await chrome.close();
    dist.close();
  }
  console.log(shots.join('\n'));
}

async function gameBench(secs, range = {}) {
  const dist = await serve();
  const chrome = await launch();
  try {
    for (const city of [true, false]) {
      const game = await gamePage(chrome, dist.url, city, !!range.gpu, '&webgpu=0');
      const cdp = range.profile ? await game.page.context().newCDPSession(game.page) : null;
      if (cdp) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
        await cdp.send('Profiler.start');
      }
      const out = await game.page.evaluate(
        async ([secs, range]) => {
          const S = globalThis.STREAM;
          const { off, probe, cruise, gpu: meter, ...ranges } = range;
          if (globalThis.STREAM_RANGE) Object.assign(globalThis.STREAM_RANGE, ranges);
          if (S && off === 1) S.on = false;
          if (S && off === 2) S.group.visible = false;
          if (S && off === 3) for (const st of S.statics.values()) st.group.parent.remove(st.group);
          if (S && off === 3) S.statics.clear();
          const { SIM, renderer, render, startDrive, apStart, step, camera, AP, P, cityReady, MAP, playerReset } =
            globalThis;
          const path = [];
          if (cruise) {
            const heading = (q) => Math.atan2(q.dz, q.dx);
            const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
            const chain = (e0, fwd0) => {
              const used = new Set();
              const segs = [];
              let len = 0;
              for (let e = e0, fwd = fwd0; e && !used.has(e) && len < 6000;) {
                used.add(e);
                const ln = fwd ? e.lane[0] : e.lane[1];
                if (!ln) break;
                segs.push(ln);
                len += ln.len;
                const n = fwd ? e.nb : e.na;
                const h0 = heading(ln.at(ln.len));
                let best = null;
                let bestTurn = 0.35;
                for (const a of n.arms) {
                  if (a.e === e || used.has(a.e) || a.e.kind !== 'main' || a.e.lot || !a.e.lane) continue;
                  const next = a.end === 0 ? a.e.lane[0] : a.e.lane[1];
                  if (!next || turn(heading(next.at(0)), h0) >= bestTurn) continue;
                  bestTurn = turn(heading(next.at(0)), h0);
                  best = [a.e, a.end === 0];
                }
                if (!best) break;
                [e, fwd] = best;
              }
              return { segs, len };
            };
            let best = { len: 0, segs: [] };
            for (const e of MAP.edgeList)
              if (e.kind === 'main' && !e.lot && e.lane)
                for (const fwd of [true, false]) {
                  const c = chain(e, fwd);
                  if (c.len > best.len) best = c;
                }
            for (const ln of best.segs)
              for (let d = 0; d < ln.len; d += 0.5) {
                const q = ln.at(d);
                path.push([q.x, q.z, heading(q)]);
              }
            startDrive('free');
            playerReset(path[0][0], path[0][1], path[0][2], cruise / 3.6);
          } else {
            startDrive('exam');
            apStart();
          }
          P.hand = false;
          SIM.state = 'drive';
          if (cityReady) await cityReady(120000);
          const gl = renderer.getContext();
          const pixel = new Uint8Array(4);
          const info = renderer.info;
          info.autoReset = false;
          const orig = renderer.render.bind(renderer);
          let pass = null;
          renderer.render = (s, c) => {
            const c0 = info.render.calls;
            const t0 = info.render.triangles;
            const m0 = performance.now();
            orig(s, c);
            if (pass) {
              const k = c === camera ? 'main' : 'mirror';
              pass[k].push([info.render.calls - c0, info.render.triangles - t0, performance.now() - m0]);
            }
          };
          const rows = [];
          const heapNow = async () => {
            if (!globalThis.gc) return null;
            globalThis.gc();
            await new Promise((r) => setTimeout(r, 200));
            globalThis.gc();
            return +(performance.memory.usedJSHeapSize / 1e6).toFixed(0);
          };
          const heapStartMB = await heapNow();
          const frames = probe ? probe + 1 : Math.round(secs * 60);
          const mirrorCams = new Set((globalThis.cockpit?.mirrors || []).map((m) => m.cam));
          const breakdown = {};
          const sortOf = (o) => {
            for (let p = o; p; p = p.parent) {
              if ((p.name || '').startsWith('static_')) return o.isMesh && o.parent === p ? 'roads' : 'signals';
              if (S && p === S.group) {
                if (o.name) return o.name.replace(/_[a-z0-9]+$/, '').slice(0, 14);
                const mat = Object.keys(S.mats).find((k) => S.mats[k] === o.material);
                return mat ? 'tile:' + mat : 'stream:' + o.type;
              }
              if (p === camera.parent) return 'car';
            }
            return (
              'world:' +
              (o.name || o.parent?.name || o.material.name || o.material.type).slice(0, 18) +
              (o.isInstancedMesh ? ' inst' : '') +
              ' ' +
              (o.material.color ? o.material.color.getHexString() : '')
            );
          };
          const direct = renderer.renderBufferDirect;
          const compiledBy = [];
          renderer.renderBufferDirect = function (cam, scene, geometry, material, object, group) {
            if (probe && f === probe) {
              const k = (cam === camera ? 'main' : mirrorCams.has(cam) ? 'mirror' : 'other') + ' ' + sortOf(object);
              const b = (breakdown[k] = breakdown[k] || [0, 0]);
              b[0]++;
              const n = geometry.index ? geometry.index.count : geometry.attributes.position.count;
              b[1] += (Math.min(n, geometry.drawRange.count) / 3) * (object.isInstancedMesh ? object.count : 1);
            }
            const n0 = renderer.info.programs.length;
            const out = direct.call(this, cam, scene, geometry, material, object, group);
            if (renderer.info.programs.length > n0) {
              const m = object.material;
              compiledBy.push(
                [
                  f,
                  cam === camera ? 'main' : mirrorCams.has(cam) ? 'mirror' : 'shadow',
                  material.type,
                  sortOf(object),
                  object.isInstancedMesh ? 'instanced' + (object.instanceColor ? '+colour' : '') : object.type,
                  m.type + (m.map ? ' map' : '') + (m.alphaTest ? ' alphaTest' : '') + ' side ' + m.side,
                ].join(' '),
              );
            }
            return out;
          };
          const labels = () => {
            const map = new Map();
            const name = (t, where) => {
              const gl = t && renderer.properties.get(t).__webglTexture;
              if (!gl || map.has(gl)) return;
              const img = t.image;
              const kind = img && img.constructor ? img.constructor.name : '';
              map.set(gl, (t.name || where) + (kind ? ' (' + kind + ')' : ''));
            };
            (globalThis.scene || globalThis.fahrsim.render_view.scene).traverse((o) => {
              for (const m of [].concat(o.material || []))
                for (const [k, v] of Object.entries(m))
                  if (v && v.isTexture) name(v, (o.name || o.type) + '.' + (m.name || m.type) + '.' + k);
            });
            const sun = SIM.sun && SIM.sun.shadow.map;
            if (sun) {
              name(sun.texture, 'sun shadow colour');
              name(sun.depthTexture, 'sun shadow depth');
            }
            for (const [i, m] of (globalThis.cockpit?.mirrors || []).entries()) name(m.rt.texture, 'mirror ' + i);
            if (S && S.trees && S.trees.rt) name(S.trees.rt.texture, 'tree impostor atlas');
            return (gl) => map.get(gl);
          };
          let gpuPeak = null;
          const gpuSample = () => {
            if (!meter || !globalThis.gpuMemory) return;
            const g = globalThis.gpuMemory(labels());
            if (!gpuPeak || g.totalMB > gpuPeak.totalMB) gpuPeak = g;
          };
          const programs0 = renderer.info.programs.length;
          let programs = programs0;
          const tags = () => {
            const st = S ? S.stats : {};
            return [st.uploads || 0, st.staticUploads || 0, st.propRebuilds || 0, st.treeRebuilds || 0];
          };
          let lastTags = tags();
          let f = 0;
          const uploads0 = S ? S.stats.uploads : 0;
          let metres = 0;
          let vmax = 0;
          let tile = '';
          let crossings = -1;
          for (f = 0; f < frames && (cruise ? f * (cruise / 3.6 / 60) * 2 < path.length - 1 : AP.on); f++) {
            pass = { main: [], mirror: [] };
            const t0 = performance.now();
            step(1 / 60);
            if (cruise) {
              const [x, z, h] = path[Math.floor(f * (cruise / 3.6 / 60) * 2)];
              Object.assign(P, { x, z, h, v: cruise / 3.6, sv: cruise / 3.6 });
            }
            const t1 = performance.now();
            metres += Math.abs(P.v) / 60;
            vmax = Math.max(vmax, Math.abs(P.v));
            const here = Math.floor(P.x / 256) + ',' + Math.floor(P.z / 256);
            if (here !== tile) {
              tile = here;
              crossings++;
            }
            render();
            const t2 = performance.now();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            const nowTags = tags();
            const newPrograms = renderer.info.programs.length - programs;
            programs = renderer.info.programs.length;
            rows.push({
              f,
              why: [
                newPrograms ? newPrograms + ' new programs' : '',
                nowTags[0] > lastTags[0] ? 'tile placed' : '',
                nowTags[1] > lastTags[1] ? 'roads uploaded' : '',
                nowTags[2] > lastTags[2] ? 'props rebuilt' : '',
                nowTags[3] > lastTags[3] ? 'trees rebuilt' : '',
                f % 120 === 0 ? 'yield' : '',
              ]
                .filter(Boolean)
                .join(', '),
              ms: performance.now() - t0,
              syncMs: performance.now() - t2,
              stepMs: t1 - t0,
              at: [Math.round(P.x), Math.round(P.z), +P.h.toFixed(2)],
              upd: globalThis.STREAM ? globalThis.STREAM.stats.updateMs : 0,
              ...pass,
            });
            lastTags = nowTags;
            if (f % 60 === 0) gpuSample();
            if (f % 120 === 0 && f !== probe) await new Promise((r) => setTimeout(r, 0));
          }
          renderer.render = orig;
          renderer.renderBufferDirect = direct;
          info.autoReset = true;
          if (probe)
            return {
              at: [Math.round(P.x), Math.round(P.z), +P.h.toFixed(2)],
              last: rows.slice(-3).map((r) => ({
                ms: +r.ms.toFixed(1),
                sync: +r.syncMs.toFixed(1),
                main: r.main.map((m) => m.map((v) => Math.round(v))),
                mirror: r.mirror.map((m) => m.map((v) => Math.round(v))),
              })),
              breakdown: Object.entries(breakdown)
                .sort((a, b) => b[1][1] - a[1][1])
                .map(([k, [n, t]]) => k + ' ' + n + ' calls ' + Math.round(t / 1000) + 'k tris'),
            };
          const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
          const q = (p) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(2);
          const mid = (v) => v.sort((x, y) => x - y)[v.length >> 1];
          const main = rows.flatMap((r) => r.main);
          const mirror = rows.flatMap((r) => r.mirror);
          return {
            frames: rows.length,
            medianMs: q(0.5),
            p95Ms: q(0.95),
            p99Ms: q(0.99),
            worstMs: +ms[ms.length - 1].toFixed(2),
            stepMedianMs: +mid(rows.map((r) => r.stepMs)).toFixed(2),
            syncMedianMs: +mid(rows.map((r) => r.syncMs)).toFixed(2),
            km: +(metres / 1000).toFixed(2),
            route: cruise ? 'cruise ' + cruise + ' km/h on the longest main-street chain' : 'exam route',
            maxKmh: Math.round(vmax * 3.6),
            tileCrossings: crossings,
            uploadsDuring: S ? S.stats.uploads - uploads0 : 0,
            mainCpuMs: +mid(main.map((m) => m[2])).toFixed(2),
            mirrorCpuMs: +mid(mirror.map((m) => m[2])).toFixed(2),
            streamMs: +mid(rows.map((r) => r.upd || 0)).toFixed(2),
            mainCallsMedian: mid(main.map((m) => m[0])),
            over25: rows.filter((r) => r.ms > 25).length,
            mainCalls: Math.max(...main.map((m) => m[0])),
            mainTris: Math.max(...main.map((m) => m[1])),
            mirrorCalls: Math.max(...mirror.map((m) => m[0])),
            slowSeconds: Object.values(
              rows.reduce((acc, r) => {
                const k = Math.floor(r.f / 60);
                (acc[k] = acc[k] || []).push(r);
                return acc;
              }, {}),
            )
              .map((g) => {
                const avg = (fn) => +(g.reduce((a, r) => a + fn(r), 0) / g.length).toFixed(1);
                return {
                  s: Math.floor(g[0].f / 60),
                  at: g[g.length >> 1].at,
                  ms: avg((r) => r.ms),
                  sync: avg((r) => r.syncMs),
                  main: avg((r) => r.main.reduce((a, m) => a + m[2], 0)),
                  mirror: avg((r) => r.mirror.reduce((a, m) => a + m[2], 0)),
                  calls: Math.max(...g.flatMap((r) => r.main.map((m) => m[0]))),
                  mirrorCalls: Math.max(0, ...g.flatMap((r) => r.mirror.map((m) => m[0]))),
                };
              })
              .sort((a, b) => b.ms - a.ms)
              .slice(0, 6),
            worstFrames: [...rows]
              .sort((a, b) => b.ms - a.ms)
              .slice(0, 6)
              .map((r) => ({
                f: r.f,
                why: r.why,
                ms: +r.ms.toFixed(1),
                step: +r.stepMs.toFixed(1),
                sync: +r.syncMs.toFixed(1),
                stream: +(r.upd || 0).toFixed(1),
                main: +r.main.reduce((a, m) => a + m[2], 0).toFixed(1),
                mirror: +r.mirror.reduce((a, m) => a + m[2], 0).toFixed(1),
              })),
            heapStartMB,
            gpuPeak,
            programsAtStart: programs0,
            programsCompiledDuringDrive: renderer.info.programs.length - programs0,
            newPrograms: renderer.info.programs.slice(programs0).map((q) => q.name + ' ' + q.cacheKey.slice(0, 60)),
            compiledBy,
            newProgramFrames: rows.filter((r) => r.why.includes('new programs')).map((r) => [r.f, +r.ms.toFixed(1)]),
            over25Causes: rows
              .filter((r) => r.ms > 25)
              .reduce((acc, r) => {
                const k = r.why || 'none of the tags';
                acc[k] = (acc[k] || 0) + 1;
                return acc;
              }, {}),
            heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(0) : null,
            geometries: renderer.info.memory.geometries,
            textures: renderer.info.memory.textures,
            stream: globalThis.streamStats ? globalThis.streamStats() : null,
            heapAfterGcMB: await heapNow(),
          };
        },
        [secs, range],
      );
      if (cdp) out.profile = selfTimes((await cdp.send('Profiler.stop')).profile);
      console.log(JSON.stringify({ mode: city ? 'city' : 'box', ...out, errors: game.errors.slice(0, 3) }));
      if (range.probe) await game.page.screenshot({ path: path.join(OUT, `probe-${city ? 'city' : 'box'}.png`) });
      await game.page.context().close();
    }
  } finally {
    await chrome.close();
    dist.close();
  }
}

const [command, arg, ...more] = process.argv.slice(2);
if (command === 'build') build();
else if (command === 'bench')
  await bench(Number(arg) || 1, Number(more[0]) || 3600, more.length > 1 ? more.slice(1).map(Number) : undefined);
else if (command === 'shots') await shots();
else if (command === 'game-shots') await gameShots();
else if (command === 'game-plates') await gamePlates();
else if (command === 'game-bench')
  await gameBench(
    Number(arg) || 60,
    Object.fromEntries(more.map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)])),
  );
else {
  console.log(USAGE);
  process.exitCode = 2;
}
