import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { browser, serve } from '../helpers/browser.js';

test('the cockpit plays nearby sounds in stereo and goes quiet when the drive or Sound is off', async (t) => {
  const server = await serve(fileURLToPath(new URL('../../js/', import.meta.url)));
  t.after(server.close);
  const br = await browser();
  t.after(() => br.close());
  const page = await br.newPage();
  await page.route('**/audio-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Audio</title>' }),
  );
  await page.goto(server.url + 'audio-test');
  const levels = await page.evaluate(async () => {
    const { cityAmbience } = await import('/audio/city.js');
    async function listen(kind, distance = 5, yaw = 0, active = true, muted = false, daylight = true) {
      const ctx = new OfflineAudioContext(2, 16000, 16000);
      const master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      const point = { x: 0, z: distance, v: 0 };
      const sites = { shops: [], birds: [], church: [], school: [] };
      if (kind in sites) sites[kind].push(point);
      const shot = ctx.createBuffer(1, 16000 * 6, 16000);
      shot.getChannelData(0).forEach((_, i, data) => (data[i] = Math.sin(i * 0.2)));
      const update = cityAmbience(ctx, master, sites, [shot]);
      const player = { x: 0, z: 0, h: 0, lookYaw: yaw };
      const traffic = { bus: kind === 'bus' && point, train: { ...point, on: kind === 'tram' } };
      const now = new Date(2026, 0, 14, 9).getTime();
      update(true, player, traffic, daylight, now);
      if (!active) update(false, player, traffic, daylight, now);
      const buffer = await ctx.startRendering();
      return [0, 1].map((channel) => buffer.getChannelData(channel).reduce((sum, value) => sum + value * value, 0));
    }
    const near = {};
    for (const kind of ['church', 'tram', 'bus', 'shops', 'birds', 'school']) near[kind] = await listen(kind);
    return {
      near,
      turned: await listen('bus', 5, Math.PI),
      distant: await listen('bus', 55),
      outOfRange: await listen('shops', 100),
      stopped: await listen('tram', 5, 0, false),
      muted: await listen('school', 5, 0, true, true),
      night: await listen('birds', 5, 0, true, false, false),
    };
  });
  for (const [kind, [left, right]] of Object.entries(levels.near)) {
    assert.ok(right > 0.001, kind + ' is audible');
    assert.ok(right > left, kind + ' is on the right');
  }
  assert.ok(levels.turned[0] > levels.turned[1]);
  assert.ok(levels.near.bus[1] > levels.distant[1] * 4);
  for (const name of ['outOfRange', 'stopped', 'muted', 'night']) assert.deepEqual(levels[name], [0, 0], name);
});
