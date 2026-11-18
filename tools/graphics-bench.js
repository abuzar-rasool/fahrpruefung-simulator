import { browser, openGame, serve } from '../test/helpers/browser.js';

const server = await serve(process.argv[2]);
try {
  const chrome = await browser();
  try {
    for (const [time, weather] of [
      ['tag', 'klar'],
      ['abend', 'regen'],
      ['nacht', 'nebel'],
    ]) {
      const query = '?seed=7&debug&nointro&time=' + time + '&weather=' + weather;
      const { page, errors, failed } = await openGame(chrome, server.url, query);
      try {
        const result = await page.evaluate(async () => {
          const { renderer, SIM, DT, P, step, mulberry32, startDrive } = globalThis;
          SIM.opt.voice = SIM.opt.sound = false;
          const random = Math.random;
          Math.random = mulberry32(77);
          try {
            startDrive('demo');
            SIM.speed = 0;
            for (let i = 0; i < 1800; i++) step(DT);
            const gl = renderer.getContext();
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
            const intervals = [];
            const draws = [];
            const tris = [];
            renderer.info.autoReset = false;
            let last = 0;
            for (let i = 0; i < 242; i++) {
              const now = await new Promise((ok) => globalThis.requestAnimationFrame(ok));
              if (i >= 62) {
                intervals.push(now - last);
                draws.push(renderer.info.render.calls);
                tris.push(renderer.info.render.triangles);
              }
              last = now;
              renderer.info.reset();
              step(DT);
            }
            if (SIM.state !== 'drive') throw new Error('Demo interrupted: ' + SIM.state);
            const percentile = (values, p) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * p) - 1];
            const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
            return {
              gpu,
              textures: renderer.info.memory.textures,
              frames: intervals.length,
              fps: +(1000 / mean(intervals)).toFixed(1),
              p95ms: +percentile(intervals, 0.95).toFixed(1),
              calls: Math.round(mean(draws)),
              triangles: Math.round(mean(tris)),
              endXZ: [P.x, P.z].map(Math.round),
            };
          } finally {
            renderer.info.autoReset = true;
            Math.random = random;
          }
        });
        if (errors.length || failed.length) throw new Error([...errors, ...failed].join('\n'));
        console.log(JSON.stringify({ time, weather, ...result }));
      } finally {
        await page.context().close();
      }
    }
  } finally {
    await chrome.close();
  }
} finally {
  server.close();
}
