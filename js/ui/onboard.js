// Head-tracking setup: asks for the camera, shows the camera image and lets the driver practise the looks
// in the cockpit. Shown before the first drive and from the menu ("Kopf-Tracking einrichten").
// Pages: why -> load -> (err) -> prev -> try -> done; 'keys' is the way out without a camera.
// SIM.opt.htSetup: 'done' (set up), 'skip' (the user chose keys), undefined (never asked).
// There is no personal calibration: Snap-Look works with fixed values (headtrack.js HT_CFG), "straight ahead" is
// taken when the practice starts and follows the head slowly (auto-recentre), and a sensitivity slider remains.
// (A measured calibration made the trigger too small for many people: glancing at the speedometer fired a shoulder check.)
import { clamp, escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { INPUT } from '../input/controls.js';
import { P } from '../sim/player.js';
import { HT, HT_CFG, HT_TGT, htCalibrate, htMode, htRecSave, htStart, htStop } from '../input/headtrack.js';
import { lookStep } from '../input/look.js';
import { audio } from '../audio/sound.js';
import { $ } from './dom.js';
import { camApply, keyLabel, saveOpt } from './settings.js';
import { camera, cockpit } from '../render/view.js';
import { APP } from './actions.js';

export const OB = { open: false, pg: '', i: 0, t: 0, hold: 0, sum: null, okT: 0, peak: 0, peakP: 0, lastOut: null, lastV: 0, pts: {}, ti: 0, tOk: [], faceT: 0, auto: true, hudT: 0, v: null };
// Practice prompts, spoken like the examiner. want: the value of P.lookAt that counts.
const OB_TRY = [
  { want: 'mirror', k: 'mirror', de: 'Schauen Sie in den Innenspiegel.', en: 'Look in the interior mirror.', lab: ['Innenspiegel', 'Interior mirror'], snap: ['Kopf ein wenig nach rechts oben drehen – ein kleiner Blick genügt.', 'Turn your head a little up and to the right – a small glance is enough.'] },
  { want: 'shL', k: 'shL', de: 'Jetzt Schulterblick links.', en: 'Now a left shoulder check.', lab: ['Schulterblick links', 'Shoulder left'], snap: ['Kopf kurz nach links andeuten – das Auto zeigt den ganzen Schulterblick.', 'Hint the turn to the left – the car shows the whole shoulder check.'] },
  { want: 'mirrorL', k: 'mirL', de: 'Linker Außenspiegel.', en: 'Left door mirror.', lab: ['Außenspiegel links', 'Left mirror'], snap: ['Kopf ein wenig nach links drehen und kurz halten.', 'Turn your head a little to the left and hold briefly.'] },
  { want: 'shR', k: 'shR', de: 'Und Schulterblick rechts.', en: 'And a right shoulder check.', lab: ['Schulterblick rechts', 'Shoulder right'], snap: ['Kopf kurz nach rechts andeuten – das Auto zeigt den ganzen Schulterblick.', 'Hint the turn to the right – the car shows the whole shoulder check.'] },
];
const obBi = (de, en) => '<span class="de">' + de + '</span><span class="en">' + en + '</span>';
const obKey = (a) => INPUT.map[a].filter((c) => !/^Pad:/.test(c)).map(keyLabel).join(' / ');
const obKbd = (a) => '<kbd>' + obKey(a) + '</kbd>';

function obShow(pg) {
  OB.pg = pg; OB.t = 0;
  const stage = pg === 'try';
  $('obCard').hidden = stage; $('obStage').hidden = !stage;
  for (const el of document.querySelectorAll('#obCard .pg')) el.hidden = el.dataset.pg !== pg;
  const at = { why: 0, load: 0, err: 0, keys: 0, prev: 1, cal: 2, try: 2, done: 3 }[pg];
  document.querySelectorAll('#ob .obsteps li').forEach((li, k) => { li.className = k < at ? 'done' : k === at ? 'on' : ''; });
  $('cam').hidden = true;   // no self-view in the setup beyond the small picture on the 'prev' page
  for (const el of document.querySelectorAll('#ob [data-key]')) el.textContent = obKey(el.dataset.key);
  if (pg === 'prev') { OB.faceT = 0; $('bObCal').disabled = true; }
  if (pg === 'done') {
    // a side on which the camera loses the face after a small turn: the camera stands too far to one side
    const c = SIM.opt.htCal, q = c && c.pts, side = q && q.shL && q.shL.lost && c.l < 0.3 ? ['links', 'left'] : q && q.shR && q.shR.lost && c.r < 0.3 ? ['rechts', 'right'] : null;
    // camera position: looking straight at the screen, a camera at the side sees the face turned (yaw > 0: the face
    // seems turned to the driver's left, so the camera stands to the right). The straight-ahead pose compensates it.
    const zy = HT.zero && isFinite(HT.zero.yaw) ? HT.zero.yaw : 0, off = Math.abs(zy) > 0.15 ? (zy > 0 ? ['rechts', 'right'] : ['links', 'left']) : null, deg = Math.round(Math.abs(zy) * 57.3);
    OB.camSide = off ? off[1] : '';
    $('obDoneCam').hidden = !side && !off;
    if (side) $('obDoneCamT').innerHTML = obBi('Nach ' + side[0] + ' verliert die Kamera dein Gesicht früh. Es funktioniert, aber besser steht die Kamera mittig über dem Bildschirm.', 'To the ' + side[1] + ' the camera loses your face early. It works, but the camera is better centred above the screen.');
    else if (off) $('obDoneCamT').innerHTML = obBi('Deine Kamera steht etwa ' + deg + '° seitlich (' + off[0] + '). Das wird ausgeglichen – beide Seiten funktionieren gleich.', 'Your camera is about ' + deg + '° to the ' + off[1] + '. This is compensated – both sides work the same.');
  }
  const go = document.querySelector('#obCard .pg:not([hidden]) .btn.go'); if (go && !stage) go.focus();
}
function obOpen(start) {
  OB.open = true; SIM.state = 'onboard'; OB.auto = HT.auto;
  for (const id of ['menu', 'intro']) $(id).hidden = true; $('ob').hidden = false;
  $('obGain').value = SIM.opt.htGain; P.lookYaw = 0; P.lookPitch = 0;
  if (HT.on) obShow('prev'); else obShow('why');
}
// dest: 'menu' or a drive mode
function obClose(dest) {
  OB.open = false; OB.pg = ''; HT.auto = OB.auto; HT.prov = false; $('ob').hidden = true;
  P.lookYaw = 0; P.lookPitch = 0; P.lookAt = null; P.lookD = null; SIM.state = 'menu';
  if (!SIM.opt.cam && (HT.on || HT.stream)) htStop();
  camApply(); obMenu();
  if (dest && dest !== 'menu') { APP.startDrive(dest); return; }
  $('menu').hidden = false;
  if (!SIM.opt.introSeen && SIM.introOpen && !navigator.webdriver) SIM.introOpen();
}
// Camera permission and model. The page never blocks: "ohne Kamera" stays available while the browser asks.
async function obAllow() {
  obShow('load');
  const say = (s) => { $('obLoad').innerHTML = /Modell/.test(s) ? obBi('Erkennung wird geladen …', 'Loading face recognition …') : obBi('Bitte im Browser „Zulassen“ wählen.', 'Please choose “Allow” in your browser.'); };
  say('');
  await htStart($('cam'), say);
  if (!OB.open || OB.pg !== 'load') { if (!SIM.opt.cam && !OB.open) htStop(); return; }
  if (HT.on) { SIM.opt.cam = true; $('oCam').checked = true; saveOpt(); obShow('prev'); } else obErr();
}
function obErr() {
  const R = obKbd('mirror'), Z = obKbd('shL'), X = obKbd('shR');
  const T = {
    denied: ['Die Kamera ist <em>blockiert</em>', 'The camera is blocked', '<ol><li>Klick auf das Kamera- oder Schloss-Symbol links in der Adressleiste.</li><li>Bei „Kamera“ <b>Zulassen</b> wählen.</li><li>Dann „Nochmal versuchen“ (oder die Seite neu laden).</li></ol>', '<ol><li>Click the camera or lock icon at the left of the address bar.</li><li>Set “Camera” to <b>Allow</b>.</li><li>Then “Try again” (or reload the page).</li></ol>'],
    nocam: ['Keine Kamera <em>gefunden</em>', 'No camera found', '<p>Schließ eine Webcam an (oder klapp den Laptop auf) und versuch es nochmal.</p>', '<p>Connect a webcam (or open the laptop lid) and try again.</p>'],
    busy: ['Die Kamera ist <em>belegt</em>', 'The camera is in use', '<p>Ein anderes Programm benutzt sie gerade (z. B. Zoom oder Teams). Schließ es und versuch es nochmal.</p>', '<p>Another program is using it (for example Zoom or Teams). Close it and try again.</p>'],
    model: ['Erkennung <em>nicht geladen</em>', 'Face recognition did not load', '<p>Die Gesichtserkennung wird einmalig aus dem Internet geladen. Prüf die Verbindung und versuch es nochmal.</p>', '<p>Face recognition is downloaded once from the internet. Check your connection and try again.</p>'],
    unsupported: ['Kamera hier <em>nicht nutzbar</em>', 'Camera not available here', '<p>Öffne die Seite in Chrome, Edge, Firefox oder Safari über http://localhost oder https.</p>', '<p>Open the page in Chrome, Edge, Firefox or Safari via http://localhost or https.</p>'],
  };
  const t = T[HT.err] || T.nocam;
  $('obErrH').innerHTML = '<span class="de">' + t[0] + '</span><span class="en"> ' + t[1] + '</span>';
  $('obErrB').innerHTML = '<div class="de">' + t[2] + '</div><div class="en">' + t[3] + '</div>';
  $('obErrK').innerHTML = obBi('Du kannst trotzdem sofort fahren: Spiegel ' + escHtml(R) + ', Schulterblick ' + escHtml(Z) + ' und ' + escHtml(X) + '.', 'You can still drive right away: mirrors ' + escHtml(R) + ', shoulder checks ' + escHtml(Z) + ' and ' + escHtml(X) + '.');
  obShow('err');
}
function obNoCam() {
  SIM.opt.cam = false; SIM.opt.htSetup = SIM.opt.htSetup === 'done' ? 'done' : 'skip'; $('oCam').checked = false; saveOpt();
  if (HT.on || HT.stream) htStop();
  obShow('keys');
}

// ----- camera image with face outline -----
function obPrev(dt) {
  const cv = $('obCv'), g = cv.getContext('2d'), v = HT.video, b = HT.face ? HT.box : null;
  g.save(); g.translate(cv.width, 0); g.scale(-1, 1);
  g.fillStyle = '#20242a'; g.fillRect(0, 0, cv.width, cv.height);
  if (v && v.readyState >= 2) { try { g.drawImage(v, 0, 0, cv.width, cv.height); } catch (e) { /* no picture: the outline alone is enough */ } }
  if (b) {
    const x = b.x * cv.width, y = b.y * cv.height, w = b.w * cv.width, h = b.h * cv.height, c = Math.min(w, h) * 0.22, px = w * 0.08;
    g.strokeStyle = '#3ecf73'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath();
    for (const [cx, cy, sx, sy] of [[x - px, y - px, 1, 1], [x + w + px, y - px, -1, 1], [x - px, y + h + px, 1, -1], [x + w + px, y + h + px, -1, -1]]) { g.moveTo(cx + sx * c, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + sy * c); }
    g.stroke();
  }
  g.restore();
  OB.faceT = b ? OB.faceT + dt : Math.max(0, OB.faceT - dt * 2);
  const ok = OB.faceT > 0.4; if (ok) $('bObCal').disabled = false;
  let hint;
  if (!b) hint = ['Kein Gesicht im Bild. Mehr Licht von vorn, Gesicht ganz ins Bild.', 'No face in view. More light from the front, whole face in the picture.'];
  else if (b.h < 0.22) hint = ['Etwas näher heran – etwa eine Armlänge Abstand.', 'Come a little closer – about an arm’s length away.'];
  else if (b.h > 0.8) hint = ['Etwas weiter weg – etwa eine Armlänge Abstand.', 'Move back a little – about an arm’s length away.'];
  else if (Math.abs(b.x + b.w / 2 - 0.5) > 0.22) hint = ['Setz dich mittig vor die Kamera.', 'Sit in the middle of the picture.'];
  else hint = ['Sieht gut aus. Schau zum Bildschirm, nicht zur Kamera.', 'Looks good. Look at the screen, not at the camera.'];
  const key = (ok ? 'y' : 'n') + hint[0];
  if (OB.prevKey !== key) { OB.prevKey = key; $('obFace').className = 'obface ' + (ok ? 'ok' : 'no'); $('obFace').innerHTML = ok ? obBi('✓ Gesicht erkannt', '✓ Face detected') : obBi('Gesicht wird gesucht …', 'Looking for your face …'); $('obHint').innerHTML = obBi(hint[0], hint[1]); }
}

function obRing(u) { $('obArc').style.strokeDashoffset = String(289 * (1 - clamp(u, 0, 1))); }
// The gauge: where the system thinks the head points. x in -1..1 (+ = driver's left, drawn on the left);
// zone [a, b] in the same units marks where to go; peak marks the furthest point reached.
function obGauge(x, zone, peak, lost) {
  const pc = (v) => (50 - clamp(v, -1, 1) * 50).toFixed(1) + '%', d = $('obGd'), z = $('obGz'), pk = $('obGp');
  d.style.left = pc(x); d.className = 'dot' + (lost ? ' lost' : '');
  z.hidden = !zone; if (zone) { const l = Math.max(zone[0], zone[1]), r = Math.min(zone[0], zone[1]); z.style.left = pc(l); z.style.width = ((clamp(l, -1, 1) - clamp(r, -1, 1)) * 50).toFixed(1) + '%'; }
  pk.hidden = peak == null; if (peak != null) pk.style.left = pc(peak);
}
// Screen position of a mirror (key: 'mirror' | 'mirrorL' | 'mirrorR'), or null when it is out of view
function obMirrorAt(key) {
  const m = cockpit && cockpit.mirrors.find((q) => q.key === key); if (!m) return null;
  const v = OB.v || (OB.v = new THREE.Vector3()); m.pl.getWorldPosition(v).project(camera);
  if (v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.92) return null;
  const W = window.innerWidth, H = window.innerHeight;
  return [clamp((v.x * 0.5 + 0.5) * W, 120, W - 120), clamp((-v.y * 0.5 + 0.5) * H, 150, H - 190)];
}
function obMarkAt(pos) { const r = $('obMark'); r.hidden = !pos; if (pos) { r.style.left = pos[0] + 'px'; r.style.top = pos[1] + 'px'; } }
function obSub(k, de, en) { if (OB.hintK !== k) { OB.hintK = k; $('obSub').innerHTML = de ? obBi(de, en) : ''; } }
function obTrySkip() { if (OB.pg === 'try' && OB.okT <= 0) OB.okT = 0.01; }
// ----- try it: the view follows the head -----
function obTryStart() {
  // set up: head tracking is on from now; the pose the driver has now (looking at the screen) is straight ahead
  if (OB.pg !== 'try') { SIM.opt.htCal = null; SIM.opt.htEye = null; if (SIM.opt.htMode === 'snapEye') SIM.opt.htMode = 'direct'; SIM.opt.cam = true; SIM.opt.htSetup = 'done'; $('oCam').checked = true; saveOpt(); }
  HT.prov = false; HT.auto = OB.auto; htCalibrate(); P.lookYaw = 0; P.lookPitch = 0;
  OB.ti = 0; OB.tOk = OB_TRY.map(() => false); OB.okT = 0; obShow('try');
  $('obTryBar').hidden = false; obRing(0);
  $('obChips').innerHTML = OB_TRY.map((t, k) => '<span id="obChip' + k + '"><b></b>' + obBi(t.lab[0], t.lab[1]) + '</span>').join('');
  obTryShow();
}
function obTryShow() {
  const t = OB_TRY[OB.ti]; OB.t = 0; OB.hintK = ''; OB.edgeK = '';
  $('obWho').innerHTML = obBi('Prüfer – Probe', 'Examiner – practice') + ' <b>' + (OB.ti + 1) + ' / ' + OB_TRY.length + '</b>';
  $('obTxt').innerHTML = obBi(t.de, t.en); $('obIc').textContent = HT_TGT[t.k][0] > 0 ? '↰' : '↱'; $('obProg').className = '';
  $('obSub').innerHTML = t.snap && htMode() !== 'direct' ? obBi(t.snap[0], t.snap[1]) : ''; OB.hintK = t.snap ? 'snap' : '';
  $('obMarkLab').innerHTML = obBi(t.lab[0], t.lab[1]); $('obMark').classList.remove('ok'); obRing(0);
}
function obTry(dt) {
  lookStep(dt, HT);
  const t = OB_TRY[OB.ti]; OB.t += dt;
  if (!t) return;
  const ty = HT_TGT[t.k][0], sh = t.want[0] === 's', pos = sh ? null : obMirrorAt(t.want);
  obGauge(P.lookYaw / 2, sh ? [Math.sign(ty) * 1.25 / 2, Math.sign(ty)] : [(ty - 0.3) / 2, (ty + 0.3) / 2], null, !(HT.on && HT.face));
  obMarkAt(pos);
  // target out of view: an arrow at the screen edge shows which way to turn
  const left = ty > 0, edge = $('obEdge'); edge.hidden = !!pos || OB.okT > 0; edge.className = left ? 'l' : 'r';
  if (!edge.hidden && OB.edgeK !== t.k) { OB.edgeK = t.k; edge.innerHTML = (left ? '◀ ' : '') + obBi(t.lab[0], t.lab[1]) + (left ? '' : ' ▶'); }
  if (OB.okT > 0) { OB.okT -= dt; if (OB.okT <= 0) { OB.ti++; if (OB.ti >= OB_TRY.length) obShow('done'); else obTryShow(); } return; }
  obRing(P.lookTgt === t.want ? (P.lookHold || 0) / 0.2 : 0);
  if (P.lookAt === t.want) {
    OB.tOk[OB.ti] = true; OB.okT = 0.9; $('obChip' + OB.ti).className = 'on'; $('obMark').classList.add('ok'); obRing(1);
    $('obIc').textContent = '✓'; $('obProg').className = 'ok'; obSub('ok', 'Richtig – der Blick zählt.', 'Correct – that look counts.');
  } else if (!(HT.on && HT.face)) obSub('noface', 'Gesicht nicht erkannt – bitte zum Bildschirm schauen.', 'Face not detected – please face the screen.');
  else if (OB.t > 6) obSub('tune', 'Klappt nicht? Empfindlichkeit erhöhen – oder überspringen.', 'Not working? Raise the sensitivity – or skip.');
  else if (OB.hintK === 'noface') obSub('snap', t.snap && htMode() !== 'direct' ? t.snap[0] : '', t.snap ? t.snap[1] : '');
}

export function obFrame(dt) {
  if (!OB.open) return;
  if (OB.pg === 'prev') obPrev(dt); else if (OB.pg === 'try') obTry(dt);
  // the camera stopped under us (unplugged, permission withdrawn)
  if ((OB.pg === 'prev' || OB.pg === 'try') && !HT.on && !HT.starting) { HT.err = HT.err || 'nocam'; obErr(); }
}

// ----- menu card and status during the drive -----
export function obMenu() {
  const done = SIM.opt.htSetup === 'done' && SIM.opt.cam, c = $('bHtCta'); if (!c) return;
  c.className = 'htcta' + (done ? ' ok' : '');
  $('htCtaT').innerHTML = done ? obBi('✓ Kopf-Tracking ist eingerichtet', 'Head tracking is set up') : obBi('Kopf-Tracking einrichten', 'Set up head tracking');
  $('htCtaS').innerHTML = done ? obBi('Startet mit jeder Fahrt. Hier nochmal üben.', 'Starts with every drive. Practise again here.') : obBi('Dreh den Kopf wie im Auto – die Sicht dreht mit. 1 Minute, das Kamerabild bleibt auf deinem Gerät.', ' Turn your head as in the car – the view turns with it. 1 minute, video stays on your device.');
}
// Called when a drive starts: the camera comes on by itself once head tracking has been set up
export function obDriveStart() {
  const o = SIM.opt; OB.hudK = '';
  if (o.cam && !HT.on && !HT.starting) htStart($('cam'), () => {});
  $('cam').hidden = !(o.cam && o.selfView && HT.on); $('camstat').hidden = !o.cam;
}
export function obHud() {
  const o = SIM.opt; if (!o.cam) return;
  const now = performance.now(); if (now - OB.hudT < 250) return; OB.hudT = now;
  const K = '<kbd>' + obKey('mirror') + '</kbd> <kbd>' + obKey('shL') + '</kbd> <kbd>' + obKey('shR') + '</kbd>';
  const st = HT.on ? (HT.face ? 'ok' : now - HT.seen > 1200 ? 'lost' : 'ok') : HT.starting ? 'wait' : 'off';
  if (OB.hudK === st) return; OB.hudK = st;
  const el = $('camstat'); el.className = st; el.hidden = false;
  $('cam').hidden = !(o.selfView && HT.on); el.classList.toggle('up', !$('cam').hidden);
  el.innerHTML = '<i></i>' + (st === 'ok' ? obBi('Kopf-Tracking aktiv', ' Head tracking on') + '<button id="bRecenter" title="Geradeaus schauen, dann klicken · Look straight ahead, then click">' + obBi('zentrieren', ' re-centre') + ' <kbd>' + obKey('recenter') + '</kbd></button>'
    : st === 'lost' ? obBi('Gesicht nicht erkannt – Tasten gelten:', ' Face lost – use keys:') + ' ' + K
      : st === 'wait' ? obBi('Kamera startet …', ' Camera starting …')
        : obBi('Kamera aus – Tasten:', ' Camera off – keys:') + ' ' + K);
  const b = $('bRecenter'); if (b) b.onclick = () => { htCalibrate(); b.blur(); };
}

// Training drives only (never in the exam): a soft sound from that side and a short edge glow when a look counts
function obLookCue(ev) {
  const e = ev.detail; if (!e || SIM.state !== 'drive' || !SIM.help || SIM.mode === 'demo' || !HT_CFG.cueTrain) return;
  const el = $('lookGlow'); el.className = e.side === 'L' ? 'l' : e.side === 'R' ? 'r' : 'i'; el.hidden = false; void el.offsetWidth; el.classList.add('go');
  clearTimeout(OB.glowT); OB.glowT = setTimeout(() => { el.hidden = true; }, 800);
  if (!audio || !SIM.opt.sound) return;
  try {
    const c = audio.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null;
    o.type = 'sine'; o.frequency.setValueAtTime(e.kind === 'shoulder' ? 660 : 880, t); o.frequency.exponentialRampToValueAtTime(e.kind === 'shoulder' ? 440 : 660, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g); if (pan) { pan.pan.value = e.side === 'L' ? -0.7 : e.side === 'R' ? 0.7 : 0.2; g.connect(pan); pan.connect(audio.master); } else g.connect(audio.master);
    o.start(t); o.stop(t + 0.2);
  } catch (err) { /* sound is optional */ }
}
export function obBind() {
  window.addEventListener('fahrsim:look', obLookCue);
  $('bObAllow').onclick = obAllow; $('bObRetry').onclick = obAllow;
  for (const id of ['bObNoCam', 'bObNoCam2', 'bObNoCam3', 'bObNoCam4']) $(id).onclick = obNoCam;
  $('bObKeysOk').onclick = () => obClose('menu');
  $('bObCal').onclick = obTryStart; $('bObSkipTry').onclick = obTrySkip;
  $('obShowCv').onchange = () => { $('obCv').style.visibility = $('obShowCv').checked ? 'visible' : 'hidden'; };
  $('bObRecal2').onclick = obTryStart; $('bObTryDone').onclick = () => obShow('done');
  $('bObExam').onclick = () => obClose('exam'); $('bObTrain').onclick = () => obClose('train'); $('bObMenu').onclick = () => obClose('menu');
  $('obGain').oninput = () => { SIM.opt.htGain = +$('obGain').value; $('oGain').value = SIM.opt.htGain; saveOpt(); };
  $('bHtCta').onclick = () => obOpen(); $('bCal').onclick = () => obOpen('cal');
  window.addEventListener('keydown', (ev) => {
    if (!OB.open) return;
    if (ev.code === 'Escape') { obClose('menu'); return; }
    if (INPUT.map.recenter.includes(ev.code) && OB.pg === 'try') htCalibrate();
  });
  // Calibrations from earlier versions are no longer used (fixed values work better); the setup itself stays done
  { const o = SIM.opt; if (o.htCal || o.htEye || o.htMode === 'snapEye') { o.htCal = null; o.htEye = null; if (o.htMode === 'snapEye') o.htMode = 'snap'; saveOpt(); } }
  // The continuous mode of the first version is the default again (the user found it best); once for stored settings
  { const o = SIM.opt; if (o.htModeV !== 2) { o.htMode = 'direct'; o.htModeV = 2; if ($('oHtMode')) $('oHtMode').value = 'direct'; saveOpt(); } }
  // ?debug: save the recorded head poses for a real-world replay test (tools/htreplay.js)
  if (/[?&]debug/.test(location.search)) for (const id of ['bHtRec', 'bHtRec2']) { $(id).hidden = false; $(id).onclick = () => { const n = htRecSave(); $(id).textContent = n + ' Bilder gespeichert · frames saved'; }; }
  obMenu();
  const q = location.search, first = !SIM.opt.htSetup && !/[?&]nointro/.test(q) && !navigator.webdriver;
  if (first || /[?&]onboard/.test(q)) obOpen();
}
