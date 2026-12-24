import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { browser, serve } from '../helpers/browser.js';

const TRIES = 3;
const PATIENCE = 25000;
const HRTF_LOADS = 1000;

async function measure(url) {
  const br = await browser();
  let timer;
  const hung = new Promise((resolve) => {
    timer = setTimeout(resolve, PATIENCE, null);
  });
  try {
    return await Promise.race([
      hearEverything(br, url).catch((e) => (br.isConnected() ? Promise.reject(e) : null)),
      hung,
    ]);
  } finally {
    clearTimeout(timer);
    await br.close();
  }
}

async function hearEverything(br, url) {
  const page = await br.newPage();
  await page.route('**/audio-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Audio</title>' }),
  );
  await page.goto(url + 'audio-test');
  return await page.evaluate(async (hrtfLoads) => {
    window.keepsHrtfLoaded = new OfflineAudioContext(2, 16000, 16000);
    window.keepsHrtfLoaded.createPanner().panningModel = 'HRTF';
    await new Promise((loaded) => setTimeout(loaded, hrtfLoads));
    const { cityAmbience } = await import('/audio/city.js');
    async function listen(kind, distance = 5, yaw = 0, active = true, muted = false, daylight = true) {
      const ctx = new OfflineAudioContext(2, 16000, 16000);
      const master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      const point = { x: 0, z: distance, v: 0 };
      const sites = { birds: [], church: [] };
      if (kind in sites) sites[kind].push(point);
      const update = cityAmbience(ctx, master, sites);
      const player = { x: 0, z: 0, h: 0, lookYaw: yaw };
      const traffic = { bus: kind === 'bus' && point, train: { ...point, on: kind === 'tram' } };
      const now = new Date(2026, 0, 14, 9).getTime();
      update(true, player, traffic, daylight, now);
      if (!active) update(false, player, traffic, daylight, now);
      const buffer = await ctx.startRendering();
      return [0, 1].map((channel) => buffer.getChannelData(channel).reduce((sum, value) => sum + value * value, 0));
    }
    const near = {};
    for (const kind of ['church', 'tram', 'bus', 'birds']) near[kind] = await listen(kind);
    return {
      near,
      turned: await listen('bus', 5, Math.PI),
      distant: await listen('bus', 55),
      outOfRange: await listen('birds', 100),
      stopped: await listen('tram', 5, 0, false),
      muted: await listen('birds', 5, 0, true, true),
      night: await listen('birds', 5, 0, true, false, false),
    };
  }, HRTF_LOADS);
}

test(
  'the cockpit plays nearby sounds in stereo and goes quiet when the drive or Sound is off',
  { timeout: 120000 },
  async (t) => {
    const server = await serve(fileURLToPath(new URL('../../js/', import.meta.url)));
    t.after(server.close);
    let levels = null;
    for (let i = 0; i < TRIES && !levels; i++) levels = await measure(server.url);
    assert.ok(levels, 'the browser renders the sounds');
    for (const [kind, [left, right]] of Object.entries(levels.near)) {
      assert.ok(right > 0.001, kind + ' is audible');
      assert.ok(right > left, kind + ' is on the right');
    }
    assert.ok(levels.turned[0] > levels.turned[1]);
    assert.ok(levels.near.bus[1] > levels.distant[1] * 4);
    for (const name of ['outOfRange', 'stopped', 'muted', 'night']) assert.deepEqual(levels[name], [0, 0], name);
  },
);
