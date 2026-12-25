import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();

test(
  'the priority road plate under priority, give-way and stop signs is clear from 30 m by day, at night and in rain',
  { timeout: 300000 },
  async () => {
    const g = await game('?webgpu=0&seed=7&time=tag&weather=klar&nointro');
    const runs = await g.page.evaluate(() => {
      const gl = renderer.getContext();
      renderer.setPixelRatio(1);
      renderer.setSize(480, 300, false);
      renderer.setRenderTarget(null);
      const clearTheView = () => {
        const moving = ['pedestrians', 'crowd', 'birds'].map((name) => scene.getObjectByName(name));
        for (const o of [...VR.list, VR.lamp, VR.flash, VR.plates?.mesh, carGroup, camera, ...moving])
          if (o) o.visible = false;
      };
      const look = (s) => {
        const tx = Math.cos(s.h);
        const tz = Math.sin(s.h);
        const cam = camera.clone();
        cam.fov = (2 * Math.atan((0.6 * s.w) / 30) * 180) / Math.PI;
        cam.near = 0.1;
        cam.aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
        cam.position.set(s.x - tx * 30 + tz * 2.6, 1.25, s.z - tz * 30 - tx * 2.6);
        cam.lookAt(s.x, s.height, s.z);
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
        const lightAt = (right, up) => {
          const p = cam.position
            .clone()
            .set(s.x - tz * right * s.w, s.height + up * s.w, s.z + tx * right * s.w)
            .project(cam);
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return NaN;
          const px = new Uint8Array(4);
          gl.readPixels(
            Math.round(((p.x + 1) / 2) * gl.drawingBufferWidth),
            Math.round(((p.y + 1) / 2) * gl.drawingBufferHeight),
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            px,
          );
          return (px[0] + px[1] + px[2]) / 3;
        };
        const contrast = () => {
          renderer.render(scene, cam);
          const corners = [lightAt(-0.21, 0.17), lightAt(0.21, 0.17), lightAt(-0.21, -0.17), lightAt(0.21, -0.17)];
          return Math.min(...corners) - lightAt(0, 0);
        };
        const inFront = () => {
          const hides = scene.children.find((o) => {
            if (!o.visible) return false;
            o.visible = false;
            const clear = contrast() > 50;
            o.visible = true;
            return clear;
          });
          return hides ? hides.name || hides.type : 'unknown';
        };
        const sign = W3.signLog.find((o) => o.pole && o.x === s.x && o.z === s.z);
        return {
          sign: sign && sign.type,
          where: [s.x, s.z].map(Math.round).join(),
          line: lightAt(0, 0),
          frame: Math.max(lightAt(0.3, 0.353), lightAt(0.3, -0.353)),
          plate: Math.min(lightAt(-0.21, 0.17), lightAt(0.21, 0.17), lightAt(-0.21, -0.17), lightAt(0.21, -0.17)),
          hiddenBy: contrast() > 50 ? null : inFront(),
        };
      };
      return [
        ['tag', 'klar'],
        ['nacht', 'klar'],
        ['tag', 'regen'],
      ].map(([time, weather]) => {
        SIM.opt.time = time;
        SIM.opt.weather = weather;
        startDrive('free');
        clearTheView();
        return { time, weather, plates: W3.signLog.filter((s) => s.type.startsWith('zz1002:')).map(look) };
      });
    });
    for (const { time, weather, plates } of runs) {
      assert.ok(plates.length > 0, 'seed 7 has no junction where the priority road turns');
      for (const p of plates) {
        assert.ok(['prio', 'yield', 'stop'].includes(p.sign), `plate hangs under ${p.sign}`);
        assert.ok(p.plate - p.line > 50, `${time} ${weather}: the plate is hidden or blurred: ${JSON.stringify(p)}`);
        assert.ok(
          p.plate - p.frame > 50,
          `${time} ${weather}: the plate is cut at the top or bottom: ${JSON.stringify(p)}`,
        );
      }
    }
    assert.deepEqual(g.errors, []);
  },
);
