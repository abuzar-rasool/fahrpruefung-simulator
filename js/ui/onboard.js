import * as THREE from 'three';
import '../render/light.js';
import { clamp, escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { INPUT } from '../input/controls.js';
import { P } from '../sim/player.js';
import { startSimDrive } from '../sim/drive.js';
import { HT, HT_CFG, HT_TGT, htCalibrate, htMode, htRecSave, htStart, htStop } from '../input/headtrack.js';
import { lookStep } from '../input/look.js';
import { audio } from '../audio/sound.js';
import { uiMusic, uiSfx } from '../audio/uisfx.js';
import { $, $$, $1, bi, tx } from './dom.js';
import { syncDialogs } from './dialog.js';
import { camApply, keyLabel, renderKeys, saveOpt } from './settings.js';
import { camViewShow } from './camview.js';
import { camera, cockpit } from '../render/view.js';
import { APP } from './actions.js';
import { busEmit, busOn } from '../core/events.js';
import { coachBind } from './coach.js';
import { camNeeded, camSkipped, driveGate, faceGuardNext, faceGuardOn, faceSeen } from './camrules.js';
import { EX } from '../sim/examiner.js';

export const OB = {
  open: false,
  pg: '',
  plan: [],
  dest: null,
  only: null,
  t: 0,
  okT: 0,
  ti: 0,
  tOk: [],
  faceT: 0,
  auto: true,
  hudT: 0,
  lostT: 0,
  v: null,
  keys: {},
};
export const CAM_FREE =
  typeof navigator !== 'undefined' &&
  typeof location !== 'undefined' &&
  (navigator.webdriver || /[?&](nointro|debug)/.test(location.search)) &&
  !/[?&]onboard/.test(location.search);
const DISC_VERSION = () => Number(($('boot') && $('boot').dataset.disc) || 1);
const OB_TRY = [
  {
    want: 'mirror',
    k: 'mirror',
    de: 'Schauen Sie in den Innenspiegel.',
    en: 'Look in the interior mirror.',
    lab: ['Innenspiegel', 'Interior mirror'],
    snap: [
      'Kopf ein wenig nach rechts oben drehen – ein kleiner Blick genügt.',
      'Turn your head a little up and to the right – a small glance is enough.',
    ],
  },
  {
    want: 'shL',
    k: 'shL',
    de: 'Jetzt Schulterblick links.',
    en: 'Now a left shoulder check.',
    lab: ['Schulterblick links', 'Shoulder left'],
    snap: [
      'Kopf kurz nach links andeuten – das Auto zeigt den ganzen Schulterblick.',
      'Hint the turn to the left – the car shows the whole shoulder check.',
    ],
  },
  {
    want: 'mirrorL',
    k: 'mirL',
    de: 'Linker Außenspiegel.',
    en: 'Left door mirror.',
    lab: ['Außenspiegel links', 'Left mirror'],
    snap: [
      'Kopf ein wenig nach links drehen und kurz halten.',
      'Turn your head a little to the left and hold briefly.',
    ],
  },
  {
    want: 'shR',
    k: 'shR',
    de: 'Und Schulterblick rechts.',
    en: 'And a right shoulder check.',
    lab: ['Schulterblick rechts', 'Shoulder right'],
    snap: [
      'Kopf kurz nach rechts andeuten – das Auto zeigt den ganzen Schulterblick.',
      'Hint the turn to the right – the car shows the whole shoulder check.',
    ],
  },
];
const obBi = bi;
const obKey = (a) =>
  INPUT.map[a]
    .filter((c) => !/^(Pad|Touch):/.test(c))
    .map(keyLabel)
    .join(' / ');
const KEY_STEPS = [
  { id: 'gas', acts: ['gas'], de: 'Gas', en: 'Accelerate' },
  { id: 'brake', acts: ['brake'], de: 'Bremse', en: 'Brake' },
  { id: 'steer', acts: ['left', 'right'], de: 'Lenken', en: 'Steer' },
  { id: 'ind', acts: ['indL', 'indR'], de: 'Blinker', en: 'Indicators' },
  { id: 'look', acts: ['shL', 'shR'], de: 'Schulterblick (inkl. Spiegel)', en: 'Shoulder check (incl. mirror)' },
  { id: 'hand', acts: ['hand'], de: 'Handbremse', en: 'Handbrake' },
  { id: 'gear', acts: ['gear'], de: 'Gang D / N / R', en: 'Gear D / N / R' },
];
const STEP_OF = { hello: 'hello', why: 'cam', load: 'cam', err: 'cam', prev: 'cam', try: 'cam', keys: 'keys' };

export function lookKeysApply() {
  const keys = CAM_FREE || camSkipped(SIM.opt);
  document.documentElement.classList.toggle('camOnly', !keys);
  if (INPUT.lookKeys === keys) return;
  INPUT.lookKeys = keys;
  renderKeys();
}
function obNoCam() {
  OB.camSeq = (OB.camSeq || 0) + 1;
  SIM.opt.cam = false;
  SIM.opt.htSetup = 'skip';
  saveOpt();
  htStop();
  lookKeysApply();
  uiSfx('confirm');
  obNext();
}
const consentPending = () => false;
function obPlan() {
  const plan = [];
  if (/[?&]onboard/.test(location.search)) plan.push('hello');
  return plan;
}
export function obNeeded(mode) {
  if (CAM_FREE) return false;
  if (mode === undefined) return obPlan().length > 0;
  return camNeeded({ camFree: CAM_FREE, opt: SIM.opt, ht: HT });
}
export function obGate(mode, start) {
  const gate = driveGate({ setupOpen: OB.open, needsCam: !OB.open && obNeeded(mode) });
  if (gate === 'wait') {
    OB.dest = mode;
    OB.onDone = start;
  } else if (gate === 'setup') obOpen(mode, 'cam', start);
  else start(mode);
}

function obShow(pg) {
  OB.pg = pg;
  OB.t = 0;
  const trying = pg === 'try';
  SIM.obStage = !trying;
  $('ob').classList.toggle('try', trying);
  $('obStage').hidden = !trying;
  $('obTryBar').hidden = !trying;
  for (const el of $$('#obCard .pg')) el.hidden = el.dataset.pg !== pg;
  const step = STEP_OF[pg];
  const at = OB.plan.indexOf(step);
  for (const li of $$('#ob .obSteps li')) {
    const k = OB.plan.indexOf(li.dataset.s);
    li.hidden = k < 0 || OB.plan.length < 2;
    li.className = k < 0 ? '' : k < at ? 'done' : k === at ? 'on' : '';
  }
  camViewShow(false);
  $('obFoot').innerHTML =
    pg === 'keys'
      ? obBi('<kbd>Esc</kbd> hält die Fahrt an.', '<kbd>Esc</kbd> pauses the drive.')
      : pg === 'hello' || OB.plan.length < 2
        ? ''
        : obBi('<kbd>Esc</kbd> zum Menü', '<kbd>Esc</kbd> to the menu');
  if (pg === 'prev') {
    OB.faceT = 0;
    OB.prevKey = '';
    if ($('bObFast')) {
      $('bObFast').disabled = true;
      $('bObFast').innerHTML = obBi('Ohne Test starten', 'Skip test');
    }
    $('bObCal').disabled = true;
  }
  if (pg === 'hello') $('obHelloGo').hidden = consentPending();
  if (pg === 'keys') obKeysShow();
  const go = $1('#obCard .pg:not([hidden]) .btn.go:not(:disabled)');
  if (go && !trying && !(pg === 'hello' && consentPending())) go.focus({ preventScroll: true });
}
function obStepStart(step) {
  if (step === 'hello') obShow('hello');
  else if (step === 'cam') obShow(HT.on ? 'prev' : 'why');
  else if (step === 'keys') obShow('keys');
  else obFinish();
}
function obNext() {
  const step = STEP_OF[OB.pg];
  const i = OB.plan.indexOf(step);
  const next = OB.plan[i + 1];
  if (next) obStepStart(next);
  else obFinish();
}
export function obOpen(dest = null, only = null, onDone = null) {
  OB.open = true;
  OB.dest = dest;
  OB.onDone = onDone;
  OB.only = only;
  OB.plan = only ? [only] : obPlan();
  if (only === 'cam' && !dest && !SIM.opt.keysDone) OB.plan.push('keys');
  if (!OB.plan.length) {
    OB.open = false;
    return;
  }
  SIM.state = 'onboard';
  OB.auto = HT.auto;
  for (const id of ['menu', 'intro', 'report', 'pause', 'settings', 'help']) $(id).hidden = true;
  $('ob').hidden = false;
  syncDialogs();
  $('obGain').value = SIM.opt.htGain;
  P.lookYaw = 0;
  P.lookPitch = 0;
  uiMusic(true);
  obStepStart(OB.plan[0]);
}
function obClose() {
  OB.open = false;
  OB.pg = '';
  SIM.obStage = false;
  HT.auto = OB.auto;
  $('ob').hidden = true;
  $('ob').classList.remove('try');
  P.lookYaw = 0;
  P.lookPitch = 0;
  P.lookAt = null;
  P.lookD = null;
  SIM.state = 'menu';
  camApply();
}
function obFinish() {
  const dest = OB.dest;
  const onDone = OB.onDone;
  OB.dest = null;
  OB.onDone = null;
  obClose();
  if (onDone) {
    onDone(dest);
    return;
  }
  if (dest) {
    APP.startDrive(dest);
    return;
  }
  busEmit('menu');
  $('menu').hidden = false;
}
function obCancel() {
  obClose();
  busEmit('menu');
  $('menu').hidden = false;
}
function obHelloDone() {
  SIM.opt.discV = DISC_VERSION();
  saveOpt();
  obNext();
}
async function obAllow() {
  const seq = (OB.camSeq = (OB.camSeq || 0) + 1);
  obShow('load');
  const say = (s) => {
    $('obLoad').innerHTML = /Modell/.test(s)
      ? obBi('Erkennung wird geladen …', 'Loading face detection …')
      : obBi('Bitte im Browser „Zulassen“ wählen.', 'Please choose “Allow” in your browser.');
  };
  say('');
  await htStart($('cam'), say);
  if (seq !== OB.camSeq) {
    htStop();
    return;
  }
  if (!OB.open || OB.pg !== 'load') return;
  if (HT.on) {
    SIM.opt.cam = true;
    saveOpt();
    obShow('prev');
  } else obErr();
}
function obErr() {
  const T = {
    denied: [
      'Kamera blockiert',
      'Camera blocked',
      '<ol><li>Klick auf das Schloss links in der Adressleiste.</li><li>Kamera auf <b>Zulassen</b> stellen.</li><li>Nochmal versuchen.</li></ol>',
      '<ol><li>Click the lock at the left of the address bar.</li><li>Set Camera to <b>Allow</b>.</li><li>Try again.</li></ol>',
    ],
    nocam: [
      'Keine Kamera gefunden',
      'No camera found',
      '<p>Schließ eine Webcam an oder klapp den Laptop auf.</p>',
      '<p>Connect a webcam or open the laptop lid.</p>',
    ],
    busy: [
      'Kamera belegt',
      'Camera in use',
      '<p>Ein anderes Programm nutzt sie, zum Beispiel Zoom oder Teams. Schließ es.</p>',
      '<p>Another app is using it, for example Zoom or Teams. Close it.</p>',
    ],
    model: [
      'Erkennung nicht geladen',
      'Face detection did not load',
      '<p>Sie wird einmal aus dem Internet geladen. Prüf deine Verbindung.</p>',
      '<p>It is downloaded once from the internet. Check your connection.</p>',
    ],
    unsupported: [
      'Kamera hier nicht nutzbar',
      'Camera not available here',
      '<p>Öffne Glowlane in Chrome, Edge, Firefox oder Safari.</p>',
      '<p>Open Glowlane in Chrome, Edge, Firefox or Safari.</p>',
    ],
  };
  const t = T[HT.err] || T.nocam;
  $('obErrH').innerHTML = obBi(t[0], t[1]);
  $('obErrB').innerHTML = '<div class="de">' + t[2] + '</div><div class="en">' + t[3] + '</div>';
  uiSfx('error');
  obShow('err');
}

function obPrev(dt) {
  const cv = $('obCv');
  const g = cv.getContext('2d');
  const v = HT.video;
  const b = HT.face ? HT.box : null;
  g.save();
  g.translate(cv.width, 0);
  g.scale(-1, 1);
  g.fillStyle = '#20242a';
  g.fillRect(0, 0, cv.width, cv.height);
  if (v && v.readyState >= 2) {
    try {
      g.drawImage(v, 0, 0, cv.width, cv.height);
    } catch (e) {}
  }
  if (b) {
    const x = b.x * cv.width;
    const y = b.y * cv.height;
    const w = b.w * cv.width;
    const h = b.h * cv.height;
    const c = Math.min(w, h) * 0.22;
    const px = w * 0.08;
    g.strokeStyle = '#3ecf73';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    for (const [cx, cy, sx, sy] of [
      [x - px, y - px, 1, 1],
      [x + w + px, y - px, -1, 1],
      [x - px, y + h + px, 1, -1],
      [x + w + px, y + h + px, -1, -1],
    ]) {
      g.moveTo(cx + sx * c, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + sy * c);
    }
    g.stroke();
  }
  g.restore();
  OB.faceT = b ? OB.faceT + dt : Math.max(0, OB.faceT - dt * 2);
  const ok = OB.faceT > 0.4 && !!b;
  if ($('bObFast')) $('bObFast').disabled = !ok;
  $('bObCal').disabled = !ok;
  let hint;
  if (!b)
    hint = [
      'Kein Gesicht im Bild. Mehr Licht von vorn, Gesicht ganz ins Bild.',
      'No face in view. More light from the front, whole face in the picture.',
    ];
  else if (b.h < 0.22)
    hint = ['Etwas näher heran – etwa eine Armlänge Abstand.', 'Come a little closer – about an arm’s length away.'];
  else if (b.h > 0.8)
    hint = ['Etwas weiter weg – etwa eine Armlänge Abstand.', 'Move back a little – about an arm’s length away.'];
  else if (Math.abs(b.x + b.w / 2 - 0.5) > 0.22)
    hint = ['Setz dich mittig vor die Kamera.', 'Sit in the middle of the picture.'];
  else
    hint = [
      'Sieht gut aus. Schau zum Bildschirm, nicht zur Kamera.',
      'Looks good. Look at the screen, not at the camera.',
    ];
  const key = (ok ? 'y' : 'n') + hint[0];
  if (OB.prevKey !== key) {
    OB.prevKey = key;
    $('obFace').className = 'obface ' + (ok ? 'ok' : 'no');
    $('obFace').innerHTML = ok
      ? obBi('✓ Gesicht erkannt', '✓ Face found')
      : obBi('Gesicht wird gesucht …', 'Looking for your face …');
    $('obHint').innerHTML = obBi(hint[0], hint[1]);
  }
}

function obRing(u) {
  $('obArc').style.strokeDashoffset = String(289 * (1 - clamp(u, 0, 1)));
}
function obGauge(x, zone, peak, lost) {
  const pc = (v) => (50 - clamp(v, -1, 1) * 50).toFixed(1) + '%';
  const d = $('obGd');
  const z = $('obGz');
  const pk = $('obGp');
  d.style.left = pc(x);
  d.className = 'dot' + (lost ? ' lost' : '');
  z.hidden = !zone;
  if (zone) {
    const l = Math.max(zone[0], zone[1]);
    const r = Math.min(zone[0], zone[1]);
    z.style.left = pc(l);
    z.style.width = ((clamp(l, -1, 1) - clamp(r, -1, 1)) * 50).toFixed(1) + '%';
  }
  pk.hidden = peak == null;
  if (peak != null) pk.style.left = pc(peak);
}
function obMirrorAt(key) {
  const m = cockpit && cockpit.mirrors.find((q) => q.key === key);
  if (!m) return null;
  const v = OB.v || (OB.v = new THREE.Vector3());
  m.pl.getWorldPosition(v).project(camera);
  if (v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.92) return null;
  const W = window.innerWidth;
  const H = window.innerHeight;
  return [clamp((v.x * 0.5 + 0.5) * W, 120, W - 120), clamp((-v.y * 0.5 + 0.5) * H, 150, H - 190)];
}
function obMarkAt(pos) {
  const r = $('obMark');
  r.hidden = !pos;
  if (pos) {
    r.style.left = pos[0] + 'px';
    r.style.top = pos[1] + 'px';
  }
}
function obSub(k, de, en) {
  if (OB.hintK !== k) {
    OB.hintK = k;
    $('obSub').innerHTML = de ? obBi(de, en) : '';
  }
}
function obTrySkip() {
  if (OB.pg === 'try' && OB.okT <= 0) OB.okT = 0.01;
}
function obCamFast() {
  SIM.opt.htCal = null;
  SIM.opt.htEye = null;
  if (SIM.opt.htMode === 'snapEye') SIM.opt.htMode = 'direct';
  SIM.opt.cam = true;
  SIM.opt.htSetup = 'done';
  saveOpt();
  HT.auto = OB.auto;
  htCalibrate();
  P.lookYaw = 0;
  P.lookPitch = 0;
  lookKeysApply();
  busEmit('htSetupDone', { guided_looks_completed: 0, head_tracking_mode: htMode() });
  uiSfx('confirm');
  obNext();
}
function obTryStart() {
  if (OB.pg !== 'try') startSimDrive('exam', true);
  SIM.opt.htCal = null;
  SIM.opt.htEye = null;
  if (SIM.opt.htMode === 'snapEye') SIM.opt.htMode = 'direct';
  SIM.opt.cam = true;
  saveOpt();
  HT.auto = OB.auto;
  htCalibrate();
  P.lookYaw = 0;
  P.lookPitch = 0;
  OB.ti = 0;
  OB.tOk = OB_TRY.map(() => false);
  OB.okT = 0;
  obShow('try');
  obRing(0);
  $('obChips').innerHTML = OB_TRY.map(
    (t, k) => '<span id="obChip' + k + '"><b></b>' + obBi(t.lab[0], t.lab[1]) + '</span>',
  ).join('');
  obTryShow();
}
function obTryDone() {
  SIM.opt.htSetup = 'done';
  saveOpt();
  lookKeysApply();
  busEmit('htSetupDone', {
    guided_looks_completed: (OB.tOk || []).filter(Boolean).length,
    head_tracking_mode: htMode(),
  });
  uiSfx('confirm');
  obNext();
}
function obTryShow() {
  const t = OB_TRY[OB.ti];
  OB.t = 0;
  OB.hintK = '';
  OB.edgeK = '';
  $('obWho').innerHTML =
    obBi('Kamera-Kalibrierung', 'Camera calibration') + ' <b>' + (OB.ti + 1) + ' / ' + OB_TRY.length + '</b>';
  $('obTxt').innerHTML = obBi(t.de, t.en);
  $('obIc').textContent = HT_TGT[t.k][0] > 0 ? '↰' : '↱';
  $('obProg').className = '';
  $('obSub').innerHTML = t.snap && htMode() !== 'direct' ? obBi(t.snap[0], t.snap[1]) : '';
  OB.hintK = t.snap ? 'snap' : '';
  $('obMarkLab').innerHTML = obBi(t.lab[0], t.lab[1]);
  $('obMark').classList.remove('ok');
  obRing(0);
}
function obTry(dt) {
  lookStep(dt, HT);
  const t = OB_TRY[OB.ti];
  OB.t += dt;
  if (!t) return;
  const ty = HT_TGT[t.k][0];
  const sh = t.want[0] === 's';
  const pos = sh ? null : obMirrorAt(t.want);
  obGauge(
    P.lookYaw / 2,
    sh ? [(Math.sign(ty) * 1.25) / 2, Math.sign(ty)] : [(ty - 0.3) / 2, (ty + 0.3) / 2],
    null,
    !(HT.on && HT.face),
  );
  obMarkAt(pos);
  const left = ty > 0;
  const edge = $('obEdge');
  edge.hidden = !!pos || OB.okT > 0;
  edge.className = left ? 'l' : 'r';
  if (!edge.hidden && OB.edgeK !== t.k) {
    OB.edgeK = t.k;
    edge.innerHTML = (left ? '◀ ' : '') + obBi(t.lab[0], t.lab[1]) + (left ? '' : ' ▶');
  }
  if (OB.okT > 0) {
    OB.okT -= dt;
    if (OB.okT <= 0) {
      OB.ti++;
      if (OB.ti >= OB_TRY.length) obTryDone();
      else obTryShow();
    }
    return;
  }
  obRing(P.lookTgt === t.want ? (P.lookHold || 0) / 0.2 : 0);
  if (P.lookAt === t.want) {
    OB.tOk[OB.ti] = true;
    OB.okT = 0.9;
    $('obChip' + OB.ti).className = 'on';
    $('obMark').classList.add('ok');
    obRing(1);
    $('obIc').textContent = '✓';
    $('obProg').className = 'ok';
    obSub('ok', 'Richtig – der Blick zählt.', 'Correct – that look counts.');
  } else if (!(HT.on && HT.face))
    obSub(
      'noface',
      'Gesicht nicht erkannt – bitte zum Bildschirm schauen.',
      'Face not detected – please face the screen.',
    );
  else if (OB.t > 6)
    obSub(
      'tune',
      'Klappt nicht? Empfindlichkeit erhöhen oder überspringen.',
      'Not working? Raise the sensitivity or skip.',
    );
  else if (OB.hintK === 'noface')
    obSub('snap', t.snap && htMode() !== 'direct' ? t.snap[0] : '', t.snap ? t.snap[1] : '');
}

function obKeysShow() {
  const steps = KEY_STEPS.filter(
    (s) => (s.id !== 'gear' || SIM.opt.trans !== 'manual') && (s.id !== 'look' || INPUT.lookKeys),
  );
  OB.keys = {};
  $('obKeys').innerHTML = steps
    .map(
      (s) =>
        '<div class="obKey" id="obK_' +
        s.id +
        '"><span class="caps">' +
        s.acts.map((a) => '<kbd data-act="' + a + '">' + escHtml(obKey(a) || '-') + '</kbd>').join('') +
        '</span><span>' +
        obBi(s.de, s.en) +
        '</span><i></i></div>',
    )
    .join('');
  OB.keySteps = steps;
  const label = OB.dest
    ? ['Los geht’s', 'Let’s go']
    : OB.only === 'keys' || SIM.opt.lastMode
      ? ['Fertig', 'Done']
      : ['Erste Fahrt starten', 'Start your first drive'];
  $('bObGo').innerHTML = obBi(label[0], label[1]);
}
function obKeyPress(code, down) {
  for (const el of $$('#obKeys kbd[data-act]')) {
    if (!INPUT.map[el.dataset.act].includes(code)) continue;
    el.classList.toggle('down', down);
    if (!down) continue;
    OB.keys[el.dataset.act] = true;
  }
  for (const s of OB.keySteps || []) {
    const ok = s.acts.every((a) => OB.keys[a]);
    const tile = $('obK_' + s.id);
    if (ok && !tile.classList.contains('ok')) {
      tile.classList.add('ok');
      uiSfx('toggle');
    }
  }
}
function obKeysDone() {
  SIM.opt.keysDone = true;
  saveOpt();
  obNext();
}

export function obFrame(dt) {
  if (!OB.open) return;
  if (OB.pg === 'prev') obPrev(dt);
  else if (OB.pg === 'try') obTry(dt);
  if ((OB.pg === 'prev' || OB.pg === 'try') && !HT.on && !HT.starting) {
    HT.err = HT.err || 'nocam';
    obErr();
  }
}

export function obDriveStart() {
  const o = SIM.opt;
  OB.hudK = '';
  OB.lostT = 0;
  if (o.cam && !HT.on && !HT.starting) htStart($('cam'), () => {});
  $('camstat').hidden = !o.cam;
  camViewShow(!!(o.cam && o.selfView && HT.on));
}
export function obHud() {
  const o = SIM.opt;
  if (!o.cam) return;
  const now = performance.now();
  if (now - OB.hudT < 250) return;
  OB.hudT = now;
  const seen = faceSeen(HT, now);
  const st = seen === 'turned' ? 'ok' : seen;
  if (OB.hudK === st) return;
  OB.hudK = st;
  const el = $('camstat');
  el.className = st;
  el.hidden = false;
  camViewShow(!!(o.selfView && HT.on));
  el.innerHTML =
    '<i></i>' +
    (st === 'ok'
      ? obBi('Kamera aktiv', 'Camera on') +
        '<button id="bRecenter" type="button" title="' +
        tx('Geradeaus schauen, dann klicken', 'Look straight ahead, then click') +
        '">' +
        obBi('zentrieren', 're-centre') +
        ' <kbd>' +
        obKey('recenter') +
        '</kbd></button>'
      : st === 'lost'
        ? obBi('Gesicht nicht erkannt', 'Face not found')
        : st === 'wait'
          ? obBi('Kamera startet …', 'Camera starting …')
          : obBi('Kamera aus', 'Camera off'));
  const b = $('bRecenter');
  if (b)
    b.onclick = () => {
      htCalibrate();
      b.blur();
    };
}
export function faceGuardStep() {
  const on = faceGuardOn({ camFree: CAM_FREE, mode: SIM.mode, opt: SIM.opt, phase: EX.phase });
  const face = on ? faceSeen(HT, performance.now()) : 'ok';
  const next = faceGuardNext(SIM.state, face);
  if (next === 'look') {
    SIM.state = 'look';
    faceWaitShow(face);
    return true;
  }
  if (SIM.state === 'look') {
    faceWaitHide();
    SIM.state = 'drive';
    SIM.acc = 0;
    uiSfx('confirm');
  }
  return false;
}
function faceWaitHide() {
  $('faceWait').hidden = true;
}
function faceWaitShow(st) {
  if (OB.fwK === st && !$('faceWait').hidden) return;
  OB.fwK = st;
  const T = {
    lost: [
      'Wir sehen dich nicht',
      'We can’t see you',
      'Schau zum Bildschirm. Die Fahrt geht gleich weiter.',
      'Look at the screen. The drive goes on right away.',
    ],
    wait: ['Kamera startet …', 'Camera starting …', 'Einen Moment bitte.', 'One moment please.'],
    off: ['Kamera aus', 'Camera off', 'Ohne Kamera zählen keine Blicke.', 'Without the camera no checks count.'],
  }[st];
  $('fwT').innerHTML = obBi(T[0], T[1]);
  $('fwS').innerHTML = obBi(T[2], T[3]);
  $('bFwRetry').hidden = st !== 'off';
  if ($('bFwKeys')) $('bFwKeys').hidden = st === 'wait';
  $('faceWait').hidden = false;
}

function obLookCue(ev) {
  const e = ev.detail;
  const camCue = !!(SIM.opt.cam && HT.on);
  if (!e || SIM.state !== 'drive' || (!SIM.help && !camCue) || SIM.mode === 'demo' || !HT_CFG.cueTrain) return;
  const el = $('lookGlow');
  el.className = e.side === 'L' ? 'l' : e.side === 'R' ? 'r' : 'i';
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add('go');
  clearTimeout(OB.glowT);
  OB.glowT = setTimeout(() => {
    el.hidden = true;
  }, 800);
  if (!SIM.help || !audio || !SIM.opt.sound) return;
  try {
    const c = audio.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    o.type = 'sine';
    o.frequency.setValueAtTime(e.kind === 'shoulder' ? 660 : 880, t);
    o.frequency.exponentialRampToValueAtTime(e.kind === 'shoulder' ? 440 : 660, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    if (pan) {
      pan.pan.value = e.side === 'L' ? -0.7 : e.side === 'R' ? 0.7 : 0.2;
      g.connect(pan);
      pan.connect(audio.master);
    } else g.connect(audio.master);
    o.start(t);
    o.stop(t + 0.2);
  } catch (err) {}
}
export function obBind() {
  coachBind();
  window.addEventListener('fahrsim:look', obLookCue);
  $('bObHello').onclick = obHelloDone;
  $('bObAllow').onclick = obAllow;
  $('bObRetry').onclick = obAllow;
  $('bObNoCam').onclick = obNoCam;
  $('bObNoCam2').onclick = obNoCam;
  if ($('bObLoadNoCam')) $('bObLoadNoCam').onclick = obNoCam;
  if ($('bObPrevNoCam')) $('bObPrevNoCam').onclick = obNoCam;
  if ($('bObFast')) $('bObFast').onclick = obCamFast;
  $('bObCal').onclick = obTryStart;
  if ($('bObRecenter'))
    $('bObRecenter').onclick = () => {
      htCalibrate();
      uiSfx('select');
      obSub('cal', 'Mitte gesetzt – schau jetzt in die Richtung.', 'Center calibrated – now glance toward the target.');
    };
  $('bObSkipTry').onclick = obTrySkip;
  $('bObGo').onclick = obKeysDone;
  $('bFwRetry').onclick = () => {
    HT.err = '';
    htStart($('cam'), () => {});
  };
  if ($('bFwKeys'))
    $('bFwKeys').onclick = () => {
      SIM.opt.cam = false;
      SIM.opt.htSetup = 'skip';
      saveOpt();
      htStop();
      lookKeysApply();
      camApply();
      faceWaitHide();
      SIM.state = 'drive';
      SIM.acc = 0;
      uiSfx('confirm');
    };
  $('bFwMenu').onclick = () => {
    faceWaitHide();
    SIM.state = 'pause';
    $('bMenu').click();
  };
  $('obGain').oninput = () => {
    SIM.opt.htGain = +$('obGain').value;
    $('oGain').value = SIM.opt.htGain;
    saveOpt();
  };
  $('bCal').onclick = () => {
    $('settings').hidden = true;
    obOpen(null, 'cam');
  };
  busOn('consentDone', () => {
    if (OB.open && OB.pg === 'hello') obHelloDone();
  });
  busOn('consentAsk', () => {
    if (OB.open && OB.pg === 'hello') $('obHelloGo').hidden = true;
  });
  busOn('settingChanged', (k) => {
    if (k === 'cam') lookKeysApply();
  });
  busOn('bootDone', () => {
    if (SIM.state === 'drive' || OB.open) return;
    if (/[?&]onboard/.test(location.search) || (!CAM_FREE && obNeeded())) obOpen(null);
  });
  window.addEventListener(
    'keydown',
    (ev) => {
      if (!OB.open) return;
      if (OB.pg === 'keys' && !ev.repeat) {
        const used = KEY_STEPS.some((s) => s.acts.some((a) => INPUT.map[a].includes(ev.code)));
        if (used) {
          ev.preventDefault();
          ev.stopPropagation();
          obKeyPress(ev.code, true);
          return;
        }
      }
      if (ev.code === 'Escape' && OB.pg !== 'hello') {
        ev.stopPropagation();
        obCancel();
        return;
      }
      if (INPUT.map.recenter.includes(ev.code) && OB.pg === 'try') htCalibrate();
    },
    true,
  );
  window.addEventListener('keyup', (ev) => {
    if (OB.open && OB.pg === 'keys') obKeyPress(ev.code, false);
  });
  {
    const o = SIM.opt;
    if (o.htCal || o.htEye || o.htMode === 'snapEye') {
      o.htCal = null;
      o.htEye = null;
      if (o.htMode === 'snapEye') o.htMode = 'snap';
      saveOpt();
    }
  }
  {
    const o = SIM.opt;
    if (o.htModeV !== 2) {
      o.htMode = 'direct';
      o.htModeV = 2;
      saveOpt();
    }
  }
  if (/[?&]debug/.test(location.search))
    for (const id of ['bHtRec', 'bHtRec2']) {
      $(id).hidden = false;
      $(id).onclick = () => {
        const n = htRecSave();
        $(id).textContent = n + ' frames';
      };
    }
}
