import { chromium } from 'playwright';
const sc = process.argv[2] || 'full';
const VID = process.argv[3];
const OUT = process.env.OUT || '/tmp';
const BASE = process.env.BASE || 'http://localhost:8765/drive.html';
const res = [];
const check = (n, ok, info) => {
  res.push(!!ok);
  console.log(
    (ok ? 'PASS ' : 'FAIL ') +
      n +
      (info === undefined ? '' : '  ' + (typeof info === 'string' ? info : JSON.stringify(info))),
  );
};
(async () => {
  const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'];
  if (VID)
    args.push(
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + VID,
    );
  const b = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args,
  });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/status of 404|net::|^INFO:/.test(m.text())) errs.push(m.text());
  });
  const fail = { denied: 'NotAllowedError', nocam: 'NotFoundError', busy: 'NotReadableError' }[sc];
  if (fail)
    await p.addInitScript((n) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('test', n));
    }, fail);
  const waitFor = async (fn, ms, a) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await p.evaluate(fn, a).catch(() => false)) return true;
      await p.waitForTimeout(100);
    }
    return false;
  };
  const shot = (n) => p.screenshot({ path: OUT + '/ht_' + sc + '_' + n + '.png' });
  const openPage = async () => {
    await p.goto(BASE + '?onboard=1&mute');
    return waitFor(() => document.documentElement.classList.contains('boot-ready'), 60000);
  };
  check('the city loads', await openPage());
  if (await p.isVisible('#consentNo')) await p.click('#consentNo');
  check(
    'first visit: the camera comes first, once',
    await waitFor(() => OB.pg === 'why' && document.getElementById('bObBack').hidden, 60000),
  );
  await shot('first');
  await p.click('#bObNoCam');
  check(
    'going on with the keys leads to the home screen',
    await waitFor(() => !OB.open && !document.getElementById('menu').hidden, 3000),
  );
  await p.click('#bHomeCam');
  check('the setup opens from the home screen', await waitFor(() => OB.open && OB.pg === 'why', 3000));

  if (fail) {
    await p.click('#bObAllow');
    check('error page for ' + fail, await waitFor(() => OB.pg === 'err', 6000), await p.evaluate(() => HT.err));
    const t = await p.evaluate(() => document.getElementById('obErrB').innerText);
    await shot('err');
    check(
      'the error says what is wrong',
      { NotAllowedError: /blockiert/, NotFoundError: /keine Kamera/, NotReadableError: /belegt/ }[fail].test(t),
      t,
    );
    await p.keyboard.press('Escape');
    check('Esc goes to the menu', await waitFor(() => !OB.open && !document.getElementById('menu').hidden, 2000));
    await p.click('#bContinue');
    check('a drive starts without the camera', await waitFor(() => SIM.state === 'drive' && !HT.on, 5000));
  } else {
    await p.click('#bObAllow');
    check(
      'camera and recognition start',
      await waitFor(() => HT.on, 30000),
      await p.evaluate(() => HT.status + ' ' + HT.err),
    );
    check('face page', await waitFor(() => OB.pg === 'prev', 5000));
    check(
      'face detected, Next enabled',
      await waitFor(() => HT.face && !document.getElementById('bObCal').disabled, 15000),
    );
    await shot('face');
    await p.click('#bObCal');
    check('Next goes straight to the practice (no calibration)', await waitFor(() => OB.pg === 'try', 2000));
    await shot('try');
    if (sc === 'skip') {
      for (let i = 0; i < 4; i++) {
        await p.click('#bObSkipTry');
        await waitFor((i) => OB.ti > i || !OB.open, 3000, i);
      }
    } else {
      const hit = [];
      for (let i = 0; i < 4; i++) {
        const ok = await waitFor((i) => OB.tOk[i] || !OB.open, 22000, i);
        hit.push(await p.evaluate((i) => !!OB.tOk[i], i));
        if (!ok || !hit[i]) await p.click('#bObSkipTry');
        await p.waitForTimeout(1100);
      }
      check('practice: both shoulder checks answered by the head movement', hit[1] && hit[3], hit);
      check('practice: left door mirror answered by the head movement', hit[2], hit);
    }
    check('the practice ends on the home screen', await waitFor(() => !OB.open, 3000));
    const o = await p.evaluate(() => ({
      setup: SIM.opt.htSetup,
      cam: SIM.opt.cam,
      cal: SIM.opt.htCal,
      mode: SIM.opt.htMode,
    }));
    check(
      'set up: head tracking on, no stored calibration, direct mode',
      o.setup === 'done' && o.cam && !o.cal && o.mode === 'direct',
      o,
    );
    await p.evaluate(() => startDrive('exam'));
    check(
      'the drive starts with head tracking on',
      await waitFor(() => SIM.state === 'drive' && SIM.mode === 'exam' && HT.on, 5000),
    );
    await p.waitForTimeout(6000);
    const d = await p.evaluate(() => ({
      looks: (P.lookLog || []).map((e) => e.look + '/' + e.src),
      face: HT.face,
      cam: !document.getElementById('cam').hidden,
    }));
    check('during the drive the head movements give looks', d.looks.length > 0 && d.face, d);
    check('no self-view camera picture during the drive', !d.cam);
    await p.keyboard.press('KeyM');
    await p.waitForTimeout(300);
    check('the M key gives no mirror check', await p.evaluate(() => !(P.lookLog || []).some((e) => e.src === 'key')));
    await shot('drive');
    await openPage();
    await p.waitForTimeout(1000);
    check(
      'second visit: no setup and no recommendation, the menu is open',
      await p.evaluate(
        () => !OB.open && !document.getElementById('menu').hidden && document.getElementById('bHomeCam').hidden,
      ),
    );
  }
  check('no page errors', errs.length === 0, errs.slice(0, 3));
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed (' + sc + ')');
  await b.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
