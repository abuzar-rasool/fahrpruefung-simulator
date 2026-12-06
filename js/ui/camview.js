import { SIM } from '../core/state.js';
import { HT } from '../input/headtrack.js';
import { $, tx } from './dom.js';

export const CAM_CORNERS = ['br', 'bl', 'tl', 'tr'];
const VIEW = { drawn: -1, accent: '' };

export const camCorner = () => (CAM_CORNERS.includes(SIM.opt.camCorner) ? SIM.opt.camCorner : 'br');

export function camNextCorner(corner) {
  const at = CAM_CORNERS.indexOf(corner);
  return CAM_CORNERS[(at + 1) % CAM_CORNERS.length];
}

export function camViewShow(on) {
  const box = $('camBox');
  box.hidden = !on;
  box.className = camCorner();
  $('camstat').classList.toggle('up', on && camCorner() === 'br');
  VIEW.drawn = -1;
}

export function camViewBind(onMove) {
  $('bCamCorner').onclick = (ev) => {
    SIM.opt.camCorner = camNextCorner(camCorner());
    camViewShow(!$('camBox').hidden);
    if (onMove) onMove();
    ev.currentTarget.blur();
  };
}

export function camViewDraw() {
  if ($('camBox').hidden || VIEW.drawn === HT.last) return;
  VIEW.drawn = HT.last;
  const cv = $('camCv');
  const g = cv.getContext('2d');
  if (!g) return;
  const w = cv.width;
  const h = cv.height;
  g.save();
  g.translate(w, 0);
  g.scale(-1, 1);
  g.fillStyle = '#20242a';
  g.fillRect(0, 0, w, h);
  const v = HT.video;
  if (v && v.readyState >= 2) {
    try {
      g.drawImage(v, 0, 0, w, h);
    } catch (e) {}
  }
  const lm = HT.face ? HT.lm : null;
  if (lm) {
    camPoints(g, lm, w, h);
    camDirection(g, lm, w, h);
  }
  g.restore();
  camLabel(g, w, h, !!lm);
}

function camAccent() {
  if (!VIEW.accent)
    VIEW.accent = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#8ec5ff';
  return VIEW.accent;
}

function camPoints(g, lm, w, h) {
  const r = Math.max(1, w / 220);
  g.fillStyle = 'rgba(62, 207, 115, 0.85)';
  for (const p of lm) g.fillRect(p.x * w - r / 2, p.y * h - r / 2, r, r);
}

function camDirection(g, lm, w, h) {
  const nose = lm[1];
  const a = lm[234];
  const b = lm[454];
  const top = lm[10];
  const chin = lm[152];
  if (!nose || !a || !b || !top || !chin) return;
  const cx = (a.x + b.x) / 2;
  const cy = (top.y + chin.y) / 2;
  const size = Math.hypot(b.x - a.x, chin.y - top.y);
  const x0 = nose.x * w;
  const y0 = nose.y * h;
  const k = 3.2;
  const x1 = x0 + (nose.x - cx) * k * w;
  const y1 = y0 + (nose.y - cy) * k * h;
  g.strokeStyle = camAccent();
  g.fillStyle = camAccent();
  g.lineWidth = Math.max(2, size * w * 0.03);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const head = g.lineWidth * 3;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 - head * Math.cos(ang - 0.5), y1 - head * Math.sin(ang - 0.5));
  g.lineTo(x1 - head * Math.cos(ang + 0.5), y1 - head * Math.sin(ang + 0.5));
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(x0, y0, g.lineWidth * 1.2, 0, Math.PI * 2);
  g.fill();
}

function camLabel(g, w, h, face) {
  const deg = Math.round((HT.yaw || 0) * 57.3);
  const text = !face ? tx('kein Gesicht', 'no face') : deg > 2 ? '◀ ' + deg + '°' : deg < -2 ? -deg + '° ▶' : '▲ 0°';
  const fs = Math.round(h * 0.085);
  g.font = '600 ' + fs + 'px system-ui, sans-serif';
  const pad = fs * 0.4;
  const tw = g.measureText(text).width;
  g.fillStyle = 'rgba(16, 18, 22, 0.7)';
  g.fillRect(pad, h - fs - pad * 3, tw + pad * 2, fs + pad * 2);
  g.fillStyle = face ? camAccent() : '#e8a33d';
  g.fillText(text, pad * 2, h - pad * 2.4);
}
