import * as THREE from 'three';
import '../render/light.js';
import { clamp } from '../core/util.js';
import { SIM } from '../core/state.js';
import { INPUT } from '../input/controls.js';
import { P } from '../sim/player.js';
import { startSimDrive } from '../sim/drive.js';
import { HT, HT_CFG, HT_TGT, htCalibrate, htMode, htRecSave, htStart, htStop } from '../input/headtrack.js';
import { lookStep } from '../input/look.js';
import { audio } from '../audio/sound.js';
import { uiMusic, uiSfx } from '../audio/uisfx.js';
import { $, $$, $1, bi } from './dom.js';
import { syncDialogs } from './dialog.js';
import { camApply, renderKeys, saveOpt } from './settings.js';
import { camViewShow } from './camview.js';
import { camera, cockpit } from '../render/view.js';
import { busEmit, busOn } from '../core/events.js';
import { coachBind } from './coach.js';
import { camInUse, faceGuardNext, faceGuardOn, faceSeen } from './camrules.js';
import { EX } from '../sim/examiner.js';

export const OB = {
  open: false,
  pg: '',
  t: 0,
  okT: 0,
  ti: 0,
  tOk: [],
  faceT: 0,
  auto: true,
  hudT: 0,
  lostT: 0,
  v: null,
};
export const CAM_FREE =
  typeof navigator !== 'undefined' &&
  typeof location !== 'undefined' &&
  (navigator.webdriver || /[?&](nointro|debug)/.test(location.search)) &&
  !/[?&]onboard/.test(location.search);
const OB_TRY = [
  {
    want: 'mirror',
    k: 'mirror',
    de: 'Schau in den Innenspiegel.',
    en: 'Look in the interior mirror.',
    lab: ['Innenspiegel', 'Interior mirror'],
    snap: [
      'Dreh den Kopf ein wenig nach rechts oben. Ein kurzer Blick genügt.',
      'Turn your head a little up and to the right. A short glance is enough.',
    ],
  },
  {
    want: 'shL',
    k: 'shL',
    de: 'Jetzt der Schulterblick links.',
    en: 'Now a left shoulder check.',
    lab: ['Schulterblick links', 'Shoulder left'],
    snap: [
      'Dreh den Kopf kurz nach links. Den Rest macht das Auto.',
      'Turn your head briefly to the left. The car does the rest.',
    ],
  },
  {
    want: 'mirrorL',
    k: 'mirL',
    de: 'Schau in den linken Außenspiegel.',
    en: 'Look in the left door mirror.',
    lab: ['Außenspiegel links', 'Left mirror'],
    snap: [
      'Dreh den Kopf ein wenig nach links und halte kurz.',
      'Turn your head a little to the left and hold it briefly.',
    ],
  },
  {
    want: 'shR',
    k: 'shR',
    de: 'Jetzt der Schulterblick rechts.',
    en: 'Now a right shoulder check.',
    lab: ['Schulterblick rechts', 'Shoulder right'],
    snap: [
      'Dreh den Kopf kurz nach rechts. Den Rest macht das Auto.',
      'Turn your head briefly to the right. The car does the rest.',
    ],
  },
];
const obBi = bi;
const STATUS_MS = 2000;

export function lookKeysApply() {
  const keys = CAM_FREE || !camInUse(SIM.opt);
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
  obClose();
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
  camViewShow(false);
  if (pg === 'prev') {
    OB.faceT = 0;
    OB.prevKey = '';
    OB.hintT = 0;
    const css = getComputedStyle(document.documentElement);
    OB.shade = css.getPropertyValue('--surface');
    OB.accent = css.getPropertyValue('--brand');
    $('bObFast').disabled = true;
    $('bObCal').disabled = true;
  }
  const go = $1('#obCard .pg:not([hidden]) .btn.go:not(:disabled)');
  const title = $1('#obCard .pg:not([hidden]) h1');
  if (trying) $('bObRecenter').focus({ preventScroll: true });
  else (go || title)?.focus({ preventScroll: true });
}
export function obOpen() {
  OB.open = true;
  SIM.state = 'onboard';
  OB.auto = HT.auto;
  for (const id of ['menu', 'report', 'drive', 'pause', 'settings', 'help']) $(id).hidden = true;
  $('ob').hidden = false;
  syncDialogs();
  $('obGain').value = SIM.opt.htGain;
  P.lookYaw = 0;
  P.lookPitch = 0;
  uiMusic(true);
  obShow(HT.on ? 'prev' : 'why');
}
function obClose() {
  OB.camSeq = (OB.camSeq || 0) + 1;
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
  $('menu').hidden = false;
  busEmit('menu');
}
function obCancel() {
  if (!camInUse(SIM.opt)) {
    SIM.opt.cam = false;
    saveOpt();
    htStop();
  }
  obClose();
}
async function obAllow() {
  const seq = (OB.camSeq = (OB.camSeq || 0) + 1);
  obShow('load');
  const say = (s) => {
    $('obLoad').innerHTML = /Modell/.test(s)
      ? obBi('Die Gesichtserkennung wird geladen.', 'Loading face detection.')
      : obBi('Wähle im Browser „Zulassen“.', 'Choose “Allow” in your browser.');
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
      'Der Browser blockiert die Kamera.',
      'The browser is blocking the camera.',
      '<ol><li>Klicke auf das Schloss links in der Adressleiste.</li><li>Stelle die Kamera auf <b>Zulassen</b>.</li><li>Versuche es nochmal.</li></ol>',
      '<ol><li>Click the lock at the left of the address bar.</li><li>Set Camera to <b>Allow</b>.</li><li>Try again.</li></ol>',
    ],
    nocam: [
      'Wir haben keine Kamera gefunden.',
      'We found no camera.',
      '<p>Schließe eine Webcam an oder klappe den Laptop auf.</p>',
      '<p>Connect a webcam or open the laptop lid.</p>',
    ],
    busy: [
      'Die Kamera ist belegt.',
      'The camera is in use.',
      '<p>Ein anderes Programm nutzt sie, zum Beispiel Zoom oder Teams. Schließe es.</p>',
      '<p>Another app is using it, for example Zoom or Teams. Close it.</p>',
    ],
    model: [
      'Die Gesichtserkennung wurde nicht geladen.',
      'Face detection did not load.',
      '<p>Sie wird einmal aus dem Internet geladen. Prüfe deine Verbindung.</p>',
      '<p>It is downloaded once from the internet. Check your connection.</p>',
    ],
    unsupported: [
      'Dieser Browser gibt die Kamera nicht frei.',
      'This browser does not offer the camera.',
      '<p>Öffne Glowlane in Chrome, Edge, Firefox oder Safari.</p>',
      '<p>Open Glowlane in Chrome, Edge, Firefox or Safari.</p>',
    ],
  };
  const t = T[HT.err] || T.nocam;
  $('obErrB').innerHTML =
    '<div class="de"><p>' + t[0] + '</p>' + t[2] + '</div><div class="en"><p>' + t[1] + '</p>' + t[3] + '</div>';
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
  g.fillStyle = OB.shade;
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
    g.strokeStyle = OB.accent;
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
  $('bObFast').disabled = !ok;
  $('bObCal').disabled = !ok;
  obPrevHint(b, ok, performance.now());
}
function obPrevHint(b, ok, now) {
  let hint = ['Schau geradeaus und halte kurz still.', 'Look straight ahead and hold still for a moment.'];
  if (!b)
    hint = [
      'Wir sehen dein Gesicht nicht. Mehr Licht von vorne hilft.',
      'We cannot see your face. More light from the front helps.',
    ];
  else if (b.h < 0.22) hint = ['Komm etwas näher heran.', 'Come a little closer.'];
  else if (b.h > 0.8) hint = ['Geh etwas weiter zurück.', 'Move back a little.'];
  else if (Math.abs(b.x + b.w / 2 - 0.5) > 0.22)
    hint = ['Setz dich mittig vor die Kamera.', 'Sit in the middle of the picture.'];
  if (OB.prevKey === hint[0] || now - OB.hintT < STATUS_MS) return;
  OB.prevKey = hint[0];
  OB.hintT = now;
  $('obHint').classList.toggle('ok', ok);
  $('obHint').innerHTML = obBi(hint[0], hint[1]);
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
    r.style.left = (100 * pos[0]) / window.innerWidth + '%';
    r.style.top = (100 * pos[1]) / window.innerHeight + '%';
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
  obClose();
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
  obClose();
}
function obTryShow() {
  const t = OB_TRY[OB.ti];
  OB.t = 0;
  OB.hintK = '';
  OB.edgeK = '';
  $('obWho').innerHTML = obBi(
    'Blick ' + (OB.ti + 1) + ' von ' + OB_TRY.length,
    'Look ' + (OB.ti + 1) + ' of ' + OB_TRY.length,
  );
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
    obSub('ok', 'Richtig, dieser Blick zählt.', 'Correct, this look counts.');
  } else if (!(HT.on && HT.face))
    obSub(
      'noface',
      'Wir sehen dein Gesicht nicht. Schau zum Bildschirm.',
      'We cannot see your face. Look at the screen.',
    );
  else if (OB.t > 6)
    obSub(
      'tune',
      'Klappt es nicht? Erhöhe die Empfindlichkeit oder überspringe den Blick.',
      'Not working? Raise the sensitivity or skip this look.',
    );
  else if (OB.hintK === 'noface')
    obSub('snap', t.snap && htMode() !== 'direct' ? t.snap[0] : '', t.snap ? t.snap[1] : '');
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
  $('camstat').hidden = true;
  camViewShow(!!(o.cam && o.selfView && HT.on));
}
const FACE_GONE_MS = 3000;
export function obHud() {
  const o = SIM.opt;
  if (!o.cam) return;
  const now = performance.now();
  if (now - OB.hudT < 250) return;
  OB.hudT = now;
  const gone = HT.on ? !HT.face && now - HT.seen > FACE_GONE_MS : !HT.starting;
  const st = gone ? 'lost' : 'ok';
  camViewShow(!!(o.selfView && HT.on));
  if (OB.hudK === st) return;
  OB.hudK = st;
  const el = $('camstat');
  el.className = st;
  el.hidden = !gone;
  el.innerHTML = gone ? '<i></i>' + obBi('Kamera sieht dich nicht', 'Camera cannot see you') : '';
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
      'We cannot see you',
      'Schau zum Bildschirm. Die Fahrt geht gleich weiter.',
      'Look at the screen. The drive goes on right away.',
    ],
    wait: ['Die Kamera startet', 'The camera is starting', 'Einen Moment.', 'One moment.'],
    off: [
      'Die Kamera ist aus',
      'The camera is off',
      'Starte sie neu oder fahre mit den Tasten weiter.',
      'Start it again or go on with the keyboard.',
    ],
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
      obSub('cal', 'Mitte gesetzt. Schau jetzt in die Richtung.', 'Centre set. Now look that way.');
    };
  $('bObSkipTry').onclick = obTrySkip;
  $('bObBack').onclick = () => {
    uiSfx('back');
    obCancel();
  };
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
    obOpen();
  };
  busOn('settingChanged', (k) => {
    if (k === 'cam') lookKeysApply();
  });
  window.addEventListener(
    'keydown',
    (ev) => {
      if (!OB.open) return;
      if (ev.code === 'Escape') {
        ev.stopPropagation();
        obCancel();
        return;
      }
      if (INPUT.map.recenter.includes(ev.code) && OB.pg === 'try') htCalibrate();
    },
    true,
  );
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
