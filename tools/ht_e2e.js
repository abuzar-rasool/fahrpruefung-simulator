// End-to-end test of the head-tracking setup and use, with the real face recognition on a camera video.
//   node tools/ht_e2e.js <scenario> [video.mjpeg]     scenarios: full | denied | nocam | busy | skip | keys
// Needs: python3 tools/serve.py running, Playwright (require path via NODE_PATH), Google Chrome.
// The video: a person (or a rendered head) turning left and right; --use-file-for-fake-video-capture plays it
// as the webcam. Screenshots go to $OUT (default /tmp).
const { chromium } = require('playwright');
const sc = process.argv[2] || 'full', VID = process.argv[3], OUT = process.env.OUT || '/tmp';
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (info === undefined ? '' : '  ' + (typeof info === 'string' ? info : JSON.stringify(info)))); };
(async () => {
  const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
  if (VID) args.push('--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + VID);
  const b = await chromium.launch({ headless: true, executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|net::|^INFO:/.test(m.text())) errs.push(m.text()); });
  const fail = { denied: 'NotAllowedError', nocam: 'NotFoundError', busy: 'NotReadableError' }[sc];
  if (fail) await p.addInitScript((n) => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('test', n)); }, fail);
  // Polls with evaluate(): page.waitForFunction would need 'unsafe-eval', which the page's Content Security Policy forbids
  const waitFor = async (fn, ms, a) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn, a).catch(() => false)) return true; await p.waitForTimeout(100); } return false; };
  const shot = (n) => p.screenshot({ path: OUT + '/ht_' + sc + '_' + n + '.png' });
  await p.goto('http://localhost:8765/?onboard=1'); await p.waitForTimeout(2500);
  check('setup opens on its first page', await waitFor(() => OB.open && OB.pg === 'why', 5000));
  check('three steps shown (camera, face, practice)', (await p.evaluate(() => document.querySelectorAll('#ob .obsteps li').length)) === 3);

  if (sc === 'keys') {
    await p.click('#bObNoCam'); check('keys page', await waitFor(() => OB.pg === 'keys', 2000)); await shot('keys');
    await p.click('#bObKeysOk'); check('menu after keys page', await waitFor(() => !OB.open && !document.getElementById('menu').hidden, 2000));
    await p.evaluate(() => startDrive('train')); await p.waitForTimeout(800);
    const got = [];
    for (const [k, want] of [['KeyM', 'mirror'], ['KeyZ', 'shL'], ['KeyX', 'shR']]) {
      await p.evaluate(() => { P.lookLog = []; }); await p.keyboard.press(k); await p.waitForTimeout(300);
      got.push(await p.evaluate((w) => (P.lookLog || []).some((e) => e.look === w && e.src === 'key'), want));
    }
    check('look keys give mirror and both shoulder checks', got.every(Boolean), got);
  } else if (fail) {
    await p.click('#bObAllow');
    check('error page for ' + fail, await waitFor(() => OB.pg === 'err', 6000), await p.evaluate(() => HT.err));
    const t = await p.evaluate(() => document.getElementById('obErrH').textContent); await shot('err');
    check('the error says what is wrong', { NotAllowedError: /blockiert/, NotFoundError: /gefunden/, NotReadableError: /belegt/ }[fail].test(t), t);
    await p.click('#bObNoCam3'); check('"drive without camera" gives the keys page', await waitFor(() => OB.pg === 'keys', 2000));
    await p.click('#bObKeysOk'); check('back in the menu, camera setting off', await waitFor(() => !OB.open && !SIM.opt.cam, 2000));
    await p.evaluate(() => startDrive('exam')); await p.waitForTimeout(1500);
    check('exam drive runs without a camera', await p.evaluate(() => SIM.state === 'drive' && !HT.on));
  } else {
    await p.click('#bObAllow');
    check('camera and recognition start', await waitFor(() => HT.on, 30000), await p.evaluate(() => HT.status + ' ' + HT.err));
    check('face page', await waitFor(() => OB.pg === 'prev', 5000));
    check('face detected, Next enabled', await waitFor(() => HT.face && !document.getElementById('bObCal').disabled, 15000)); await shot('face');
    await p.click('#bObCal');
    check('Next goes straight to the practice (no calibration)', await waitFor(() => OB.pg === 'try', 2000));
    const o = await p.evaluate(() => ({ setup: SIM.opt.htSetup, cam: SIM.opt.cam, cal: SIM.opt.htCal, mode: SIM.opt.htMode }));
    check('set up: head tracking on, no stored calibration, direct mode', o.setup === 'done' && o.cam && !o.cal && o.mode === 'direct', o);
    await shot('try');
    if (sc === 'skip') {
      for (let i = 0; i < 4; i++) { await p.click('#bObSkipTry'); await waitFor((i) => OB.ti > i || OB.pg === 'done', 3000, i); }
      check('skipping all four practice looks ends on the done page', await waitFor(() => OB.pg === 'done', 3000));
    } else {
      // the video turns the head left and right and glances at the mirrors; each prompt that the video's
      // movements answer turns green, the others are skipped after a while
      const hit = [];
      for (let i = 0; i < 4; i++) {
        const ok = await waitFor((i) => OB.tOk[i] || OB.pg === 'done', 22000, i);
        hit.push(await p.evaluate((i) => !!OB.tOk[i], i));
        if (!ok || !hit[i]) await p.click('#bObSkipTry');
        await p.waitForTimeout(1100);
      }
      check('practice: both shoulder checks answered by the head movement', hit[1] && hit[3], hit);
      check('practice: left door mirror answered by the head movement', hit[2], hit);
      if (await waitFor(() => OB.pg === 'try', 300)) await p.click('#bObTryDone');
      check('done page', await waitFor(() => OB.pg === 'done', 3000)); await shot('done');
      await p.click('#bObExam');
      check('exam drive starts with head tracking on', await waitFor(() => SIM.state === 'drive' && HT.on, 5000));
      await p.waitForTimeout(6000);
      const d = await p.evaluate(() => ({ looks: (P.lookLog || []).map((e) => e.look + '/' + e.src), face: HT.face, cam: !document.getElementById('cam').hidden }));
      check('during the drive the head movements give looks', d.looks.length > 0 && d.face, d);
      check('no self-view camera picture during the exam', !d.cam);
      await shot('drive');
      await p.goto('http://localhost:8765/'); await p.waitForTimeout(3000);
      check('second visit: no setup wizard, menu says it is set up', await p.evaluate(() => !OB.open && /eingerichtet/.test(document.getElementById('htCtaT').textContent)));
    }
  }
  check('no page errors', errs.length === 0, errs.slice(0, 3));
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed (' + sc + ')');
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
