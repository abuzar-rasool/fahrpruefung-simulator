import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME, serve, browser, POLL } from '../helpers/browser.js';

const ONE_TEST = { timeout: 300000 };
const SIZES = [
  [1280, 720],
  [1440, 900],
  [1920, 1080],
];
let srv;
let br;
test.before(async () => {
  srv = await serve();
  br = await browser();
});
test.after(async () => {
  await br.close();
  srv.close();
});

async function game(lang) {
  const ctx = await br.newContext({
    viewport: { width: 1280, height: 720 },
    locale: lang === 'de' ? 'de-DE' : 'en-GB',
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.addInitScript(() => localStorage.setItem('fahrsimConsent', 'no'));
  await page.goto(srv.url + GAME + '?town=offenbach&nointro&seed=7&mute');
  await page.waitForFunction(() => document.documentElement.dataset.street === 'complete', null, {
    ...POLL,
    timeout: 120000,
  });
  return page;
}

const sweep = (page, mode) =>
  page.evaluate((mode) => {
    SIM.opt.voice = false;
    startDrive(mode);
    SIM.state = 'frozen';
    const draw = renderer.render;
    renderer.render = () => {};
    const bad = [];
    let seen = 0;
    let cards = 0;
    const corner = camera.position.clone();
    const screenBox = (m) => {
      const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
      for (const x of [-0.14, 0.14])
        for (const y of [-0.475, 0.475])
          for (const z of [-0.18, 0.18]) {
            corner.set(x, y, z).applyMatrix4(m).project(camera);
            if (corner.z > 1) return null;
            const sx = ((corner.x + 1) / 2) * innerWidth;
            const sy = ((1 - corner.y) / 2) * innerHeight;
            b.x0 = Math.min(b.x0, sx);
            b.x1 = Math.max(b.x1, sx);
            b.y0 = Math.min(b.y0, sy);
            b.y1 = Math.max(b.y1, sy);
          }
      return b;
    };
    for (const n of MAP.nodeList.filter((q) => q.type === 'light')) {
      const lights = W3.sigs.filter((s) => s.n === n);
      for (const [id, list] of Object.entries(n.connMap)) {
        const e = MAP.edges[id];
        const lane = e.lane[e.nb === n ? 0 : 1];
        const c = list.find((q) => q.turn !== 'straight' && !q.closed && !q.bike);
        if (!lane || !c) continue;
        for (const gap of [1, 4, 8, 13, 16, 24]) {
          const s = lane.len - gap - 2.2;
          if (s < 3) continue;
          const q = lane.at(s);
          const h = Math.atan2(q.dz, q.dx);
          playerReset(q.x, q.z, h, 0);
          P.hand = false;
          P.v = gap > 1 ? 6 : 0;
          updatePlayerNav(P);
          if (P.e !== e) continue;
          EX.started = true;
          EX.plan = [{ node: n.id, out: c.out.id }];
          const d = describe(n, e, c.out.id);
          exSay(d[0], d[1], d[2]);
          EX.said.until = EX.plan[0];
          for (const yaw of [0, -0.35, -0.7, 0.35, 0.7]) {
            P.lookYaw = yaw;
            P.lookPitch = 0;
            hudUpdate();
            render();
            camera.updateMatrixWorld(true);
            const el = document.getElementById('instr');
            if (getComputedStyle(el).opacity === '0') continue;
            cards++;
            const r = el.getBoundingClientRect();
            for (const light of lights)
              for (const m of light.parts.box) {
                const k = m.elements;
                const ahead = (k[12] - P.x) * Math.cos(h) + (k[14] - P.z) * Math.sin(h);
                if (ahead < 0 || -k[0] * Math.cos(h) - k[2] * Math.sin(h) > -0.6) continue;
                const b = screenBox(m);
                if (!b || b.x1 < 0 || b.x0 > innerWidth || b.y1 < 0 || b.y0 > innerHeight) continue;
                seen++;
                if (b.x0 < r.right && b.x1 > r.left && b.y0 < r.bottom && b.y1 > r.top)
                  bad.push([n.id, id, gap, yaw, Math.round(b.y0), Math.round(r.bottom)].join(' '));
              }
          }
        }
      }
    }
    renderer.render = draw;
    return { bad, seen, cards };
  }, mode);

for (const lang of ['de', 'en'])
  test('the direction card never covers a traffic light on the way to its stop line: ' + lang, ONE_TEST, async () => {
    const page = await game(lang);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(
        (w) => innerWidth === w && Math.abs(camera.aspect - w / innerHeight) < 0.01,
        width,
        POLL,
      );
      for (const mode of ['train', 'exam']) {
        const { bad, seen, cards } = await sweep(page, mode);
        assert.ok(cards > 100, 'cards on screen: ' + cards);
        assert.ok(seen > 100, 'signals in view: ' + seen);
        assert.deepEqual(bad, [], `${mode} ${width}x${height}`);
      }
    }
    await page.context().close();
  });

test(
  'with hints the learner is told what to do before setting off again after the emergency stop',
  ONE_TEST,
  async () => {
    const page = await game('de');
    const told = await page.evaluate(() => {
      const clock = performance.now;
      let now = clock.call(performance);
      performance.now = () => now;
      const hint = document.getElementById('hint');
      const shown = () => {
        now += 1000;
        hudUpdate();
        return hint.hidden ? null : hint.querySelector('.pt').innerText;
      };
      const hintsIn = (lang) => {
        SIM.opt.lang = lang;
        startDrive('train');
        const lane = MAP.edges[START.edge].lane[0];
        const q = lane.at(lane.len / 2);
        playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 0);
        Object.assign(P, { hand: false, gear: 'D' });
        Object.assign(EX, { started: true, t: 60 });
        EX.task = { type: 'gb', st: 2, t: EX.t, t0: EX.t, d0: EX.dist, react: 0.5, full: 0.2 };
        step(DT);
        return [() => exLook('mirror'), () => playerAction('indL'), () => exLook('shL'), () => {}].map((act) => {
          const text = shown();
          act();
          hudUpdate();
          return text;
        });
      };
      const all = { de: hintsIn('de'), en: hintsIn('en') };
      performance.now = clock;
      return all;
    });
    await page.context().close();
    assert.deepEqual(told.de.slice(0, 3), ['Spiegel prüfen', 'Links blinken', 'Schulterblick links']);
    assert.deepEqual(told.en.slice(0, 3), ['Check mirror', 'Signal left', 'Look left']);
    for (const texts of [told.de, told.en]) assert.equal(texts.indexOf(texts[3]), 3, 'asks again for ' + texts[3]);
  },
);
