import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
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
        ['daemmerung', 'klar'],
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
              hdrSupported:
                renderer.extensions.has('EXT_color_buffer_float') ||
                renderer.extensions.has('EXT_color_buffer_half_float'),
              mirrorTypes: cockpit.mirrors.map((mirror) => mirror.rt.texture.type),
            };
          },
          [time, weather],
        );
        assert.deepEqual(result.before, result.mirror);
        assert.deepEqual(result.before, result.after);
        if (weather === 'klar') assert.equal(result.sun, { tag: 6.5, daemmerung: 0.94, nacht: 0.2 }[time]);
        else assert.ok(result.sun > 0);
        assert.ok(result.calls > 0);
        assert.ok(
          result.mirrorTypes.every(
            (type) => type === (result.hdrSupported ? THREE.HalfFloatType : THREE.UnsignedByteType),
          ),
        );
        assert.ok(result.textures.every((space) => space === ''));
        if (weather === 'nebel') {
          const { pixel, fog } = await g.page.evaluate(() => {
            const skyScene = new scene.constructor();
            const sky = SIM.sky.clone();
            sky.position.set(0, 0, 0);
            skyScene.add(sky);
            const skyCamera = camera.clone();
            skyCamera.position.set(0, 0, 0);
            skyCamera.rotation.set(Math.PI / 4, 0, 0);
            renderer.render(skyScene, skyCamera);
            const gl = renderer.getContext();
            const pixel = new Uint8Array(4);
            gl.readPixels(
              gl.drawingBufferWidth >> 1,
              gl.drawingBufferHeight >> 1,
              1,
              1,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              pixel,
            );
            const fog = scene.fog.color.getHex(renderer.outputColorSpace);
            return { pixel: Array.from(pixel.slice(0, 3)), fog: [fog >> 16, (fog >> 8) & 255, fog & 255] };
          });
          for (const [channel, actual] of pixel.entries()) {
            assert.ok(Math.abs(actual - fog[channel]) <= 2, `Sky RGB ${pixel} differs from fog RGB ${fog}`);
          }
        }
      }
      assert.deepEqual(g.errors, []);
      assert.deepEqual(g.failed, []);
    } finally {
      await br.close();
      srv.close();
    }
  },
);
