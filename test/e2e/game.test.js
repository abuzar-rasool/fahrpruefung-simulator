import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser, openGame as open, POLL } from '../helpers/browser.js';

const pages = [];
async function openGame(...args) {
  const g = await open(...args);
  pages.push(g);
  return g;
}

const ONE_TEST = { timeout: 180000 };
let srv;
let br;
test.before(async () => {
  srv = await serve();
  br = await browser();
});
test.afterEach(async () => {
  for (const g of pages.splice(0))
    await g.page
      .context()
      .close()
      .catch(() => {});
});
test.after(async () => {
  await br.close();
  srv.close();
});

test('the menu loads with no errors and no missing files', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '');
  await g.page.waitForTimeout(1000);
  assert.equal(await g.page.evaluate(() => !document.getElementById('menu').hidden), true, 'menu not shown');
  assert.deepEqual(g.errors, []);
  assert.deepEqual(g.failed, []);
  await g.page.context().close();
});

test('every mode starts and runs: exam, practice, free driving, demonstration', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  for (const mode of ['exam', 'train', 'free', 'demo']) {
    const r = await g.page.evaluate((m) => {
      startDrive(m);
      for (let i = 0; i < 60 * 20 && SIM.state === 'drive'; i++) step(DT);
      return { state: SIM.state, t: EX.t };
    }, mode);
    await g.page.waitForTimeout(300);
    assert.equal(r.state, 'drive', mode);
    assert.ok(r.t > 19, mode);
    await g.page.evaluate(() => toMenu());
  }
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test(
  'Sound mutes driving effects and examiner instructions and the engine fades out in the menu',
  ONE_TEST,
  async () => {
    const { page } = await openGame(br, srv.url);
    assert.equal(await page.evaluate(() => audio), null);
    const playback = await page.evaluate(() => {
      const calls = [];
      HTMLMediaElement.prototype.play = async () => {
        calls.push('play');
      };
      HTMLMediaElement.prototype.pause = () => calls.push('pause');
      const sound = document.getElementById('oSound');
      const voice = document.getElementById('oVoice');
      const instruction = () => speak('Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.', '');
      sound.click();
      startDrive('exam');
      const mutedAtStart = audio.master.gain.value;
      sound.click();
      instruction();
      sound.click();
      instruction();
      const mutedInDrive = audio.master.gain.value;
      sound.click();
      voice.click();
      instruction();
      voice.click();
      instruction();
      return { calls, mutedAtStart, mutedInDrive, unmuted: audio.master.gain.value };
    });
    assert.deepEqual(playback, { calls: ['play', 'pause', 'play'], mutedAtStart: 0, mutedInDrive: 0, unmuted: 1 });
    await page.waitForFunction(() => audio.eg.gain.value > 0.01, null, POLL);
    await page.evaluate(() => toMenu());
    await page.waitForFunction(() => audio.eg.gain.value < 0.00001, null, POLL);
  },
);

test(
  'signs: the official drawings are used, and almost no sign hides another one from the driver',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const st = await g.page.evaluate(() => W3.signStats);
    assert.ok(st.real >= 35, `only ${st.real} of ${st.kinds} kinds of sign use the official drawing`);
    assert.ok(st.blocked <= 6, `${st.blocked} sign posts still hide another sign`);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test(
  'the instruction card disappears once the instruction has been followed, and comes back on request',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const r = await g.page.evaluate(() => {
      startDrive('demo');
      for (let i = 0; i < 60 * 240 && !(EX.said && EX.said.until); i++) step(DT);
      const said = EX.said;
      for (let i = 0; i < 60 * 120 && said && said.until && EX.plan.includes(said.until); i++) step(DT);
      for (let i = 0; i < 30 && EX.said === said; i++) step(DT);
      return { text: said && said.de, followed: !!said && !EX.plan.includes(said.until) };
    });
    assert.ok(r.followed, 'no route instruction was said and followed');
    await g.page.evaluate(() => hudUpdate());
    const card = await g.page.evaluate(() => ({
      gone: document.getElementById('instr').classList.contains('gone'),
      text: document.getElementById('instrDe').textContent,
    }));
    assert.ok(card.gone || card.text !== r.text, 'the followed instruction is still on the card: ' + r.text);
    await g.page.evaluate(() => repeatInstruction());
    await g.page.waitForTimeout(50);
    assert.equal(await g.page.evaluate(() => document.getElementById('instr').classList.contains('gone')), false);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test('camera blocked: the setup explains how to allow it and shows the keys as keys', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    document.getElementById('bHtCta').click();
  });
  await g.page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find(
      (x) => /Kamera erlauben/.test(x.textContent) && x.offsetParent,
    );
    b.click();
  });
  await g.page.waitForFunction(
    () => document.getElementById('obErrK') && document.getElementById('obErrK').querySelector('kbd'),
    null,
    POLL,
  );
  const r = await g.page.evaluate(() => ({
    keys: document.getElementById('obErrK').querySelectorAll('kbd').length,
    text: document.getElementById('obErrK').textContent,
    consentHidden: getComputedStyle(document.getElementById('consent')).display === 'none',
  }));
  assert.ok(r.keys >= 6, 'keys shown as <kbd>: ' + r.keys);
  assert.doesNotMatch(r.text, /<kbd>/);
  assert.ok(r.consentHidden, 'the consent banner does not cover the setup card');
  assert.deepEqual(g.errors, []);
});

test(
  'show webcam: the box draws the camera picture with the face points and moves to every corner',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const r = await g.page.evaluate(() => {
      startDrive('free');
      const lm = [];
      for (let i = 0; i < 478; i++) lm.push({ x: 0.4 + (i % 20) * 0.01, y: 0.35 + Math.floor(i / 20) * 0.01, z: 0 });
      Object.assign(lm[1], { x: 0.45, y: 0.5 });
      Object.assign(lm[234], { x: 0.38, y: 0.5 });
      Object.assign(lm[454], { x: 0.62, y: 0.5 });
      Object.assign(lm[10], { x: 0.5, y: 0.3 });
      Object.assign(lm[152], { x: 0.5, y: 0.72 });
      Object.assign(HT, { on: true, face: true, video: { readyState: 0 }, lm, last: 1 });
      SIM.opt.cam = true;
      SIM.opt.selfView = true;
      SIM.opt.camCorner = 'br';
      camViewShow(true);
      camViewDraw();
      const g2 = document.getElementById('camCv').getContext('2d');
      const d = g2.getImageData(0, 0, 400, 300).data;
      let green = 0;
      let yellow = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 1] > 150 && d[i] < 120) green++;
        if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 80) yellow++;
      }
      const corners = [];
      for (let i = 0; i < 4; i++) {
        const b = document.getElementById('camBox').getBoundingClientRect();
        corners.push((b.left < innerWidth / 2 ? 'l' : 'r') + (b.top < innerHeight / 2 ? 't' : 'b'));
        document.getElementById('bCamCorner').click();
      }
      const visible = !document.getElementById('camBox').hidden;
      SIM.opt.selfView = false;
      camApply();
      Object.assign(HT, { on: false, face: false, video: null, lm: null });
      return { green, yellow, corners, visible, hiddenAfter: document.getElementById('camBox').hidden };
    });
    assert.ok(r.visible, 'the webcam box shows while driving with the setting on');
    assert.ok(r.green > 200, 'face points drawn: ' + r.green);
    assert.ok(r.yellow > 20, 'head direction drawn: ' + r.yellow);
    assert.deepEqual([...r.corners].sort(), ['lb', 'lt', 'rb', 'rt']);
    assert.ok(r.hiddenAfter, 'the box goes away when the setting is turned off');
    assert.deepEqual(g.errors, []);
  },
);

test('the exam report opens with the faults of the drive', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  const text = await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'Überschreiten', 'Over the speed limit', 1);
    showReport();
    return document.getElementById('repBody').textContent;
  });
  assert.match(text, /Over the speed limit/);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('the demonstration drive turns smoothly (no view jumps of more than 3 degrees per frame)', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?nointro&seed=43051');
  const maxStep = await g.page.evaluate(() => {
    startDrive('demo');
    let prev = P.h;
    let max = 0;
    for (let i = 0; i < 1500; i++) {
      step(DT);
      max = Math.max(max, Math.abs(wrapPi(P.h - prev)));
      prev = P.h;
    }
    return max;
  });
  assert.ok(maxStep < 3 / 57.3, `largest heading step ${(maxStep * 57.3).toFixed(1)} deg`);
  await g.page.context().close();
});

test('the demonstration shows its looks: the view turns for mirror and shoulder checks', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?nointro&seed=43051');
  const maxYaw = await g.page.evaluate(() => {
    startDrive('demo');
    let max = 0;
    for (let i = 0; i < 3600; i++) {
      step(DT);
      max = Math.max(max, Math.abs(P.lookYaw));
    }
    return max;
  });
  assert.ok(maxYaw > 1.2, `the view never turned to a shoulder check (max ${maxYaw.toFixed(2)} rad)`);
  const glances = await g.page.evaluate(() => {
    startDrive('demo');
    const seen = new Set();
    for (let i = 0; i < 60 * 30; i++) {
      step(DT);
      if (P.lookAt) seen.add(P.lookAt);
    }
    return [...seen].sort();
  });
  for (const k of ['mirror', 'mirrorL', 'shL'])
    assert.ok(glances.includes(k), `pulling out, the demo never looked at ${k} (saw ${glances})`);
  await g.page.context().close();
});

test('without ?live the page sends nothing to the developer log server', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'x', 'x', 1);
  });
  await g.page.waitForTimeout(500);
  assert.equal(g.requests.filter((u) => u.includes(':8766')).length, 0);
  assert.equal(await g.page.evaluate(() => typeof window.LIVELOG), 'undefined');
  await g.page.context().close();
});

test('security: crafted saved settings cannot change object prototypes or break the page', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.evaluate(() =>
    localStorage.setItem(
      'fahrsim',
      '{"__proto__":{"polluted":1},"constructor":{"x":1},"keys":{"gas":[1,"<img src=x onerror=alert(1)>"],"brake":"KeyS"},"fov":70}',
    ),
  );
  await g.page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  const r = await g.page.evaluate(async () => {
    for (let i = 0; i < 600 && !(typeof renderer !== 'undefined' && renderer); i++)
      await new Promise((ok) => setTimeout(ok, 100));
    return {
      polluted: {}.polluted,
      optPolluted: SIM.opt.polluted,
      gas: INPUT.map.gas,
      brake: INPUT.map.brake,
      fov: SIM.opt.fov,
    };
  });
  assert.equal(r.polluted, undefined);
  assert.equal(r.optPolluted, undefined);
  assert.deepEqual(r.gas, ['ArrowUp', 'KeyW', 'Pad:gas', 'Touch:gas'], 'invalid key list falls back to the default');
  assert.deepEqual(r.brake, ['ArrowDown', 'KeyS', 'Pad:brake', 'Touch:brake']);
  assert.equal(r.fov, 70, 'valid settings are still loaded');
  assert.deepEqual(g.errors, []);
  await g.page.evaluate(() => localStorage.removeItem('fahrsim'));
  await g.page.context().close();
});

test(
  'security: the page has a Content Security Policy that only allows its own scripts, the face-tracking CDN and EU analytics',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const csp = await g.page.evaluate(
      () => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
    );
    assert.match(
      csp,
      /script-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/eu-assets\.i\.posthog\.com 'wasm-unsafe-eval';/,
    );
    assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /'unsafe-eval'/, 'no general eval');
    await g.page.context().close();
  },
);

test('buildings never stand inside each other (seeds 33105 and 1 had 32 and 28 overlaps)', ONE_TEST, async () => {
  for (const seed of [33105, 1]) {
    const g = await openGame(br, srv.url, `?seed=${seed}&nointro`);
    const overlaps = await g.page.evaluate(() => {
      const R = window.fahrsim.sim_examiner.OBST.filter((o) => o.hl > 3).map((o) => ({
        x: o.x,
        z: o.z,
        ax: o.c,
        az: o.s,
        hw: o.hl,
        hd: o.hw,
      }));
      const reach = (f, lx, lz) => f.hw * Math.abs(f.ax * lx + f.az * lz) + f.hd * Math.abs(-f.az * lx + f.ax * lz);
      const axes = (a, b) => [
        [a.ax, a.az],
        [-a.az, a.ax],
        [b.ax, b.az],
        [-b.az, b.ax],
      ];
      const hit = (a, b) =>
        !axes(a, b).some(
          ([lx, lz]) => Math.abs((b.x - a.x) * lx + (b.z - a.z) * lz) > reach(a, lx, lz) + reach(b, lx, lz),
        );
      let n = 0;
      for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) if (hit(R[i], R[j])) n++;
      return n;
    });
    assert.equal(overlaps, 0, `seed ${seed}: ${overlaps} buildings overlap`);
    await g.page.context().close();
  }
});

test('after a crash, "continue" keeps the weather and the examiner announces the way again', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  const r = await g.page.evaluate(() => {
    SIM.opt.time = 'nacht';
    SIM.opt.weather = 'regen';
    startDrive('train');
    for (let i = 0; i < 60; i++) step(DT);
    const env = SIM.env.time + '/' + SIM.env.weather;
    EX.plan[0].said = true;
    exSay('Alte Ansage', 'Old instruction', '');
    EX.crash = { de: 'Unfall', en: 'Crash' };
    step(DT);
    const crashed = SIM.state;
    recover();
    return {
      crashed,
      state: SIM.state,
      env,
      envAfter: SIM.env.time + '/' + SIM.env.weather,
      said: EX.said.de,
      shown: document.getElementById('instrDe').textContent,
      planSaid: EX.plan[0].said,
    };
  });
  assert.equal(r.crashed, 'crash');
  assert.equal(r.state, 'drive');
  assert.equal(r.envAfter, r.env);
  assert.match(r.said, /^Bitte fahren Sie weiter/);
  assert.match(r.shown, /^Bitte fahren Sie weiter/);
  assert.equal(r.planSaid, false);
  await g.page.context().close();
});

test('wet starts keep textured asphalt and junctions face the daylight', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?seed=7&weather=regen&time=abend&nointro');
  await g.page.waitForFunction(() =>
    scene.children.some((o) => o.material?.map?.macro === 0.16 && o.material.normalMap && o.material.vertexColors),
  );
  const wrongSide = await g.page.evaluate(() => {
    const roads = scene.children.filter((o) => o.material?.map?.macro === 0.16 && o.material.vertexColors);
    let inverted = 0;
    for (const road of roads) {
      const p = road.geometry.attributes.position;
      const index = road.geometry.index.array;
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i];
        const b = index[i + 1];
        const c = index[i + 2];
        const normalY =
          (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        if (normalY < -0.001) inverted++;
      }
    }
    return inverted;
  });
  assert.equal(wrongSide, 0);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('timber trim leaves windowed gable walls exposed', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?seed=1&nointro');
  const result = await g.page.evaluate(() => {
    const facades = new Set();
    const solidFaces = new Set();
    for (const mesh of scene.children) {
      const geometry = mesh.geometry;
      if (!geometry?.index || !geometry.attributes.color || mesh.isInstancedMesh) continue;
      const windows = mesh.material.userData.envWin === 'win';
      if (!windows && mesh.material.map) continue;
      const position = geometry.attributes.position;
      const indices = geometry.index.array;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
        if (position.getY(b) !== position.getY(c) || position.getY(b) - position.getY(a) < 2.5) continue;
        const end = (v) => [position.getX(v), position.getZ(v)].join(',');
        if (end(a) !== end(b) && end(a) !== end(c)) continue;
        if (Math.hypot(position.getX(b) - position.getX(c), position.getZ(b) - position.getZ(c)) < 3) continue;
        const topEdge = [end(b), end(c)].sort().join('|') + '|' + position.getY(b);
        (windows ? facades : solidFaces).add(topEdge);
      }
    }
    return { walls: facades.size, covered: [...facades].filter((edge) => solidFaces.has(edge)).length };
  });
  assert.ok(result.walls > 0);
  assert.equal(result.covered, 0, 'wall-sized solid panels share the window surface');
});
