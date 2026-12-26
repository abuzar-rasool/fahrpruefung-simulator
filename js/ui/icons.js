const path = (d, more = '') => '<path d="' + d + '"' + more + '/>';
const circle = (cx, cy, r) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '"/>';
const rect = (x, y, w, h, rx) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '"/>';
const ghost = (d, more = '') => path(d, ' opacity=".4"' + more);
const solid = (inner) => '<g fill="currentColor" stroke="none">' + inner + '</g>';
const label = (x, y, size, text, more = '') =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" text-anchor="middle" font-size="' +
  size +
  '" font-weight="800" fill="currentColor" stroke="none" font-family="Archivo, Bahnschrift, sans-serif"' +
  more +
  '>' +
  text +
  '</text>';

const BRAKE_RING = circle(12, 12, 6.5) + path('M4.2 6.5a9.5 9.5 0 0 0 0 11') + path('M19.8 6.5a9.5 9.5 0 0 1 0 11');
const OCTAGON = path('M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7z');

export const ICONS = {
  'dir-left': path('M15 21V11a3 3 0 0 0-3-3H5') + path('M9 4 5 8l4 4'),
  'dir-right': path('M9 21V11a3 3 0 0 1 3-3h7') + path('M15 4l4 4-4 4'),
  'dir-straight': path('M12 21V4') + path('M7 9l5-5 5 5'),
  'dir-roundabout':
    ghost('M6 11a6 6 0 0 0 6 6') +
    path('M12 22v-5') +
    path('M12 17a6 6 0 1 0-6-6') +
    path('M6 11H3') +
    path('M5 8.5 2.5 11 5 13.5'),
  'dir-exit': ghost('M8 21V3', ' stroke-dasharray="2 3"') + path('M8 21v-6c0-4 3-5 9-9') + path('M12 6h5v5'),
  'dir-uturn': path('M16 21V9a4 4 0 0 0-8 0v9') + path('M4.5 14.5 8 18l3.5-3.5'),
  'dir-park':
    path('M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z') +
    path('M9.5 17V7H13a3 3 0 0 1 0 6H9.5'),
  'dir-pull': ghost('M20 21V3') + path('M15 21v-5c0-3-6-4-6-8V4') + path('M5 8l4-4 4 4'),
  'dir-lane-left':
    path('M18 3v18') + path('M6 3v3M6 10.5v3M6 18v3') + path('M12 21v-6c0-3-3-4-3-7V5') + path('M6.5 7.5 9 5l2.5 2.5'),
  'dir-lane-right':
    path('M6 3v18') +
    path('M18 3v3M18 10.5v3M18 18v3') +
    path('M12 21v-6c0-3 3-4 3-7V5') +
    path('M12.5 7.5 15 5l2.5 2.5'),
  'dir-stop': ghost('M20 21V3') + path('M6 21v-3c0-5 8-3 8-8') + solid(rect(11, 4, 6, 6, 1.5)),
  'dir-brake':
    circle(12, 12, 6) +
    path('M4.5 6.5a9 9 0 0 0 0 11') +
    path('M19.5 6.5a9 9 0 0 1 0 11') +
    path('M12 9v3.5') +
    path('M12 15h.01'),
  examiner:
    circle(9, 7, 3) +
    path('M3 20v-1a6 6 0 0 1 8.5-5.4') +
    rect(14, 12, 7, 9, 1.5) +
    path('M16 12v-1h3v1') +
    path('M16.5 16h2') +
    path('M16.5 18.5h2'),
  info: circle(12, 12, 9) + path('M12 11v5.5') + path('M12 7.8h.01'),
  mirror:
    path('M4 9h16a1 1 0 0 1 1 1v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3a1 1 0 0 1 1-1z') +
    path('M12 9V5') +
    path('M9.5 5h5') +
    path('M7.5 12.5l2-1.5'),
  'shoulder-l':
    circle(13, 7, 3.5) +
    path('M5 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2') +
    path('M6.5 10.5A6 6 0 0 1 6 4') +
    path('M3.5 6 6 3.5 8.5 5.5'),
  'shoulder-r':
    circle(11, 7, 3.5) +
    path('M19 21v-2a6 6 0 0 0-6-6H9a6 6 0 0 0-6 6v2') +
    path('M17.5 10.5A6 6 0 0 0 18 4') +
    path('M20.5 6 18 3.5 15.5 5.5'),
  eye: path('M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z') + circle(12, 12, 2.5),
  indicator: path('M9 7 4 12l5 5') + path('M4 12h6') + path('M15 7l5 5-5 5') + path('M20 12h-6'),
  'ind-l': path('M11 5 4 12l7 7v-4h9V9h-9z'),
  'ind-r': path('M13 5l7 7-7 7v-4H4V9h9z'),
  speed: path('M4.5 17a9 9 0 1 1 15 0') + path('M12 13l4-5') + circle(12, 13, 1),
  priority: path('M12 20 3 5h18z') + path('M12 14.5 8.6 8.5h6.8z'),
  signal: rect(6.5, 1.5, 11, 21, 4.5) + solid(circle(12, 6.5, 2) + circle(12, 12, 2) + circle(12, 17.5, 2)),
  stop: OCTAGON + path('M8 12h8'),
  lane:
    path('M18 3v18') + path('M6 3v3M6 10.5v3M6 18v3') + path('M12 21v-6c0-3-3-4-3-7V5') + path('M6.5 7.5 9 5l2.5 2.5'),
  kerb:
    circle(8.5, 11.5, 6) +
    solid(circle(8.5, 11.5, 1.6)) +
    path('M1.5 18.5h14v-5.5h7') +
    path('M16.5 9l1.2-2.6') +
    path('M19.5 10l2.4-1.4'),
  pedestrian:
    solid(circle(13.5, 3.8, 2.1)) +
    path('M12.6 8.2 11 13l3.4 2.4.6 3.1') +
    path('M11 13l-2.8 5.5') +
    path('M7.6 11.6l5-3.4 2.9 2.6 2.7.4') +
    path('M2.5 22h4M10 22h4M17.5 22h4'),
  cyclist: circle(6, 16, 3.5) + circle(18, 16, 3.5) + path('M6 16l4-7h5l3 7') + path('M10 9l3 7') + circle(15, 5, 1.5),
  distance:
    rect(1.5, 7.5, 5, 9, 1.5) +
    rect(17.5, 7.5, 5, 9, 1.5) +
    path('M9 12h6') +
    path('M10.5 10.5 9 12l1.5 1.5') +
    path('M13.5 10.5 15 12l-1.5 1.5'),
  collision: path('M12 2l2.2 5.6L20 5l-2.6 5.8L22 14l-5.9.6L17 21l-5-3.6L7 21l.9-6.4L2 14l4.6-3.2L4 5l5.8 2.6z'),
  gear: path('M6 5v14') + path('M12 5v14') + path('M18 5v7') + path('M6 12h12') + circle(18, 5, 1),
  clutch: rect(7, 4, 10, 13, 2) + path('M9.5 8h5M9.5 11h5M9.5 14h5') + path('M12 17v4'),
  siren:
    path('M7 17v-4a5 5 0 0 1 10 0v4') +
    path('M5 17h14v3H5z') +
    path('M12 3v2') +
    path('M4.5 6 6 7.5') +
    path('M19.5 6 18 7.5'),
  route:
    path('M12 21v-7c0-4-5-4-5-9') +
    path('M12 14c0-4 5-4 5-9') +
    path('M4.8 7.2 7 5l2.2 2.2') +
    path('M14.8 7.2 17 5l2.2 2.2'),
  'tt-park': BRAKE_RING + path('M10.5 15.5v-7h2a2.25 2.25 0 0 1 0 4.5h-2'),
  'tt-abs':
    path('M4.5 6.5a10.5 10.5 0 0 1 15 0') +
    path('M4.5 17.5a10.5 10.5 0 0 0 15 0') +
    label(12, 15.3, 9.5, 'ABS', ' textLength="19" lengthAdjust="spacingAndGlyphs"'),
  'tt-lights':
    path('M14 5c4 0 7 3 7 7s-3 7-7 7c-1.4-2-2-4.4-2-7s.6-5 2-7z') +
    path('M9 7 3 8.5') +
    path('M9 12l-6 1.5') +
    path('M9 17l-6 1.5'),
  'tt-wiper': path('M3 9a14 14 0 0 1 18 0l-3 9H6z') + path('M12 18l5-7.5') + path('M12 18h.01'),
  'tt-engine': path('M4 10h2V8h4V6h4v2h3l2 2v2h2v5h-2v2H8l-2-2H4z'),
  good: path('M5 12.5l4.5 4.5L19 7.5'),
  praise:
    path('M7.5 11 11 4.2a2.1 2.1 0 0 1 3.8 1.7L13.6 10h5.3a2 2 0 0 1 2 2.4l-1.2 6a2 2 0 0 1-2 1.6H7.5z') +
    path('M3 11h4.5v9H3z'),
  minor: circle(12, 12, 9) + path('M12 7.5v5.5') + path('M12 16.5h.01'),
  serious: path('M12 3.5 22 20H2z') + path('M12 10v4.5') + path('M12 17.2h.01'),
  fail: OCTAGON + path('M9 9l6 6') + path('M15 9l-6 6'),
  alert: path('M12 2.5 21.5 12 12 21.5 2.5 12z') + path('M12 8v4.5') + path('M12 15.5h.01'),
  'face-happy': circle(12, 12, 9) + path('M9 10h.01') + path('M15 10h.01') + path('M8 14a4.5 4.5 0 0 0 8 0'),
  'face-ok': circle(12, 12, 9) + path('M9 10h.01') + path('M15 10h.01') + path('M9 15h6'),
  'face-worried': circle(12, 12, 9) + path('M9 10h.01') + path('M15 10h.01') + path('M8.5 16c1.2-1.4 5.8-1.4 7 0'),
  'face-sad': circle(12, 12, 9) + path('M9 10h.01') + path('M15 10h.01') + path('M8 17a4.5 4.5 0 0 1 8 0'),
  clock: circle(12, 12, 8.5) + path('M12 7.5V12l3 2'),
  fullscreen: path('M4 9V4h5') + path('M15 4h5v5') + path('M20 15v5h-5') + path('M9 20H4v-5'),
  'fullscreen-exit': path('M9 4v5H4') + path('M20 9h-5V4') + path('M15 20v-5h5') + path('M4 15h5v5'),
};

const DIRECTION = {
  left: 'dir-left',
  right: 'dir-right',
  straight: 'dir-straight',
  rb: 'dir-roundabout',
  exit: 'dir-exit',
  laneL: 'dir-lane-left',
  laneR: 'dir-lane-right',
  turn: 'dir-uturn',
  park: 'dir-park',
  pull: 'dir-pull',
  stop: 'dir-stop',
  gb: 'dir-brake',
};

const use = (name) => '<use href="#i-' + name + '"/>';
const svg = (inner, cls) =>
  '<svg class="' + ('ic ' + cls).trim() + '" viewBox="0 0 24 24" aria-hidden="true">' + inner + '</svg>';
const exitNumber = (n) => (Number.isInteger(n) && n >= 1 && n <= 9 ? label(12, 13.6, 7.5, n) : '');

export const directionName = (kind) => DIRECTION[kind] || null;

export function icon(name, cls = '') {
  return svg(use(name), cls);
}

export function dirInner(kind, n) {
  const name = directionName(kind);
  if (!name) return '';
  return use(name) + (kind === 'rb' ? exitNumber(n) : '');
}

export function dirIcon(kind, n, cls = '') {
  return svg(dirInner(kind, n), cls);
}

export function iconSprite() {
  return (
    '<svg id="icons" width="0" height="0" style="position:absolute" aria-hidden="true">' +
    Object.entries(ICONS)
      .map(([name, inner]) => '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + inner + '</symbol>')
      .join('') +
    '</svg>'
  );
}

export function mountIcons() {
  if (!document.getElementById('icons')) document.body.insertAdjacentHTML('afterbegin', iconSprite());
}
