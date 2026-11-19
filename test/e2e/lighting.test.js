import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser, openGame } from '../helpers/browser.js';

test(
  'physical lighting renders clear day, night, rain and fog without changing mirror fog',
  { timeout: 180000 },
  async () => {
    const srv = await serve();
    const br = await browser();
    try {
      const g = await openGame(br, srv.url, '?debug&nointro&seed=7&time=tag&weather=klar');
      for (const [time, weather] of [
        ['tag', 'klar'],
        ['nacht', 'klar'],
        ['tag', 'regen'],
        ['tag', 'nebel'],
      ]) {
        const result = await g.page.evaluate(
          ([time, weather]) => {
            SIM.opt.time = time;
            SIM.opt.weather = weather;
            startDrive('free');
            const before = scene.fog.color.toArray();
            envMirror(true);
            const mirror = scene.fog.color.toArray();
            envMirror(false);
            render();
            const textures = [];
            scene.traverse((object) => {
              for (const material of [].concat(object.material || [])) {
                if (material.normalMap) textures.push(material.normalMap.colorSpace);
              }
            });
            return {
              before,
              mirror,
              after: scene.fog.color.toArray(),
              sun: SIM.sun.intensity,
              textures,
              calls: renderer.info.render.calls,
            };
          },
          [time, weather],
        );
        assert.deepEqual(result.before, result.mirror);
        assert.deepEqual(result.before, result.after);
        assert.ok(result.sun > 0);
        assert.ok(result.calls > 0);
        assert.ok(result.textures.every((space) => space === ''));
      }
      assert.deepEqual(g.errors, []);
      assert.deepEqual(g.failed, []);
    } finally {
      await br.close();
      srv.close();
    }
  },
);
