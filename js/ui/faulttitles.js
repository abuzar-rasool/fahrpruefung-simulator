export const FAULT_TITLES = {
  abcut: ['Einfädeln: geschnitten', 'Cut in while merging'],
  abfast: ['Richtgeschwindigkeit', 'Recommended speed'],
  abslow: ['Autobahn: zu langsam', 'Too slow on the Autobahn'],
  ball: ['Nicht auf Ball reagiert', 'Ignored the ball'],
  advisory: ['Auf dem Schutzstreifen', 'On the advisory lane'],
  ballok: ['Gut auf Ball reagiert', 'Braked for the ball'],
  bikecut: ['Radfahrer geschnitten', 'Cut in on cyclist'],
  bikefollow: ['Radfahrer: zu dicht', 'Too close behind cyclist'],
  bikecross: ['Radstreifen ohne Blick', 'Cycle lane: no checks'],
  bikegap: ['Radfahrer eng überholt', 'Passed cyclist too close'],
  bikelane: ['Auf dem Radfahrstreifen', 'Drove on the cycle lane'],
  bikeout: ['Ausscheren ohne Blick', 'Pulled out: no checks'],
  bus: ['Zu schnell am Bus', 'Too fast past the bus'],
  busok: ['Langsam am Bus vorbei', 'Slow past the bus'],
  busout: ['Bus nicht rausgelassen', 'Bus not let out'],
  busoutok: ['Bus rausgelassen', 'Let the bus pull out'],
  coast: ['Mit Kupplung gerollt', 'Coasted with clutch down'],
  crash: ['Zusammenstoß', 'Collision'],
  dawdle: ['Zu zögerlich losgefahren', 'Slow to set off'],
  door: ['Autotür nicht beachtet', 'Ignored the opening door'],
  doorok: ['Richtig auf Tür reagiert', 'Handled the opening door'],
  einordnen: ['Falsch eingeordnet', 'Wrong lane'],
  posL: ['Links nicht eingeordnet', 'Not moved left to turn'],
  posR: ['Rechts nicht eingeordnet', 'Not kept right to turn'],
  exitslow: ['Vor Ausfahrt gebremst', 'Braked before the exit'],
  followH: ['Zu dicht aufgefahren', 'Following too closely'],
  followQ: ['Abstand viel zu klein', 'Far too close behind'],
  gb: ['Gefahrbremsung verfehlt', 'Emergency stop failed'],
  gbok: ['Gefahrbremsung gut', 'Good emergency stop'],
  gpok: ['Grünpfeil gut genutzt', 'Green arrow done right'],
  gpstop: ['Grünpfeil ohne Halt', 'Green arrow: no stop'],
  hirev: ['Zu spät hochgeschaltet', 'Change up sooner'],
  ind: ['Blinker vergessen', 'No indicator'],
  indon: ['Blinker noch an', 'Indicator still on'],
  indwrong: ['Falsch geblinkt', 'Misleading indicator'],
  indside: ['Falsche Seite geblinkt', 'Indicated the wrong way'],
  indearly: ['Zu früh geblinkt', 'Indicated too early'],
  island: ['Auf die Verkehrsinsel', 'Hit the traffic island'],
  keepR: ['Links geblieben', 'Stayed in left lane'],
  keepright: ['Nicht rechts gefahren', 'Not keeping right'],
  kerb: ['Bordstein überfahren', 'Over the kerb'],
  kerbTouch: ['Bordstein berührt', 'Touched the kerb'],
  lat: ['Zu schnell in der Kurve', 'Too fast in the bend'],
  lcInd: ['Spurwechsel ohne Blinker', 'Lane change: no signal'],
  lcMir: ['Spurwechsel ohne Spiegel', 'Lane change: no mirror'],
  lcSh: ['Spurwechsel ohne Blick', 'Lane change: blind spot'],
  lights: ['Licht vergessen', 'Headlights off'],
  lorev: ['Gang zu hoch', 'Gear too high'],
  mergeok: ['Gut eingefädelt', 'Merged well'],
  mergeslow: ['Zu langsam eingefädelt', 'Merged too slowly'],
  auxend: ['Nicht eingefädelt', 'Did not merge in time'],
  gore: ['Sperrfläche überfahren', 'Crossed the hatched area'],
  mir: ['Spiegelblick vergessen', 'Missed mirror check'],
  narrow: ['Engstelle erzwungen', 'No yield at narrowing'],
  narrowGap: ['Zu eng am Hindernis', 'Too close to obstacle'],
  narrowInd: ['Ausscheren ohne Blinker', 'Pulled out, no indicator'],
  narrowMir: ['Ausscheren ohne Spiegel', 'Pulled out, no mirror'],
  narrowok: ['Engstelle gut gemeistert', 'Narrow section done well'],
  timeout: ['Aufgabe entfallen', 'Task left out'],
  nav: ['Nicht der angesagte Weg', 'Not the announced way'],
  offroad: ['Straße verlassen', 'Left the road'],
  boxBad: ['Einparken misslungen', 'Bay parking not passed'],
  boxMinor: ['Schief in der Parklücke', 'Not neat in the bay'],
  boxok: ['Gut in der Parklücke', 'Parked well in the bay'],
  boxOut: ['Ausparken ohne Blick', 'Left bay without looking'],
  parkBad: ['Einparken misslungen', 'Parking not passed'],
  parkFast: ['Zu schnell eingeparkt', 'Reversed too fast'],
  parkHand: ['Handbremse vergessen', 'Handbrake not set'],
  parkInd: ['Einparken ohne Blinker', 'No indicator to park'],
  parkKerb: ['Bordstein beim Einparken', 'Kerb hit while parking'],
  parkLook: ['Kein Rundumblick', 'No look round'],
  parkMinor: ['Einparken mit Mängeln', 'Parking with flaws'],
  parkok: ['Gut eingeparkt', 'Parked well'],
  passR: ['Rechts überholt', 'Overtook on the right'],
  pedhit: ['Fußgänger angefahren', 'Hit a pedestrian'],
  pednear: ['Fußgänger gefährdet', 'Endangered a pedestrian'],
  pedturn: ['Fußgänger nicht beachtet', 'No yield to pedestrian'],
  pedturnok: ['Fußgänger vorgelassen', 'Let pedestrians cross'],
  pullInd: ['Anfahren ohne Blinker', 'Pulled out, no indicator'],
  pullMir: ['Anfahren ohne Spiegel', 'Pulled out, no mirror'],
  pullSh: ['Anfahren ohne Blick', 'Pulled out: blind spot'],
  pullcut: ['Anfahren: geschnitten', 'Cut in pulling out'],
  pullok: ['Ausparker gut erkannt', 'Saw the car pulling out'],
  pullout: ['Zu dicht an Ausparker', 'Too close to parking car'],
  rail: ['Bahnübergang bei Rot', 'Level crossing on red'],
  railok: ['Am Bahnübergang gewartet', 'Waited at level crossing'],
  rbexit: ['Ausfahrt ohne Blinker', 'No indicator leaving'],
  rbfast: ['Kreisel: zu schnell', 'Too fast into roundabout'],
  rbind: ['Bei Einfahrt geblinkt', 'Indicated on entry'],
  rbok: ['Kreisel gut gefahren', 'Roundabout done well'],
  react: ['Gut reagiert', 'Good reaction'],
  red: ['Rot überfahren', 'Ran a red light'],
  revBad: ['Rückwärts misslungen', 'Reversing task failed'],
  revFast: ['Zu schnell rückwärts', 'Reversed too fast'],
  revLook: ['Kein Rundumblick', 'No look round'],
  revMinor: ['Rückwärts mit Mängeln', 'Reversing with flaws'],
  revok: ['Gut rückwärts gefahren', 'Reversed well'],
  row: ['Vorfahrt missachtet', 'Ignored right of way'],
  rowH: ['Vorfahrt behindert', 'Made priority car brake'],
  lookout: ['Querverkehr übersehen', 'Missed crossing traffic'],
  prioyield: ['Vorfahrt aufgegeben', 'Gave up priority'],
  rvlfast: ['Zu schnell an Kreuzung', 'Too fast at junction'],
  sh: ['Schulterblick vergessen', 'Missed shoulder check'],
  shoulder: ['Auf dem Seitenstreifen', 'Drove on hard shoulder'],
  siren: ['Einsatzwagen behindert', 'Did not make way'],
  sirenok: ['Platz gemacht', 'Made way correctly'],
  slow: ['Zu langsam', 'Too slow'],
  solid: ['Durchgezogene Linie', 'Crossed solid line'],
  speed1: ['Zu schnell', 'Over the limit'],
  speed2: ['Deutlich zu schnell', 'Well over the limit'],
  speed3: ['Tempo nicht korrigiert', 'Speed not corrected'],
  sperr: ['Sperrfläche überfahren', 'Crossed hatched area'],
  stall: ['Motor abgewürgt', 'Stalled'],
  stop: ['Stoppschild missachtet', 'Ran the stop sign'],
  stopline: ['Über die Haltlinie', 'Overran stop line'],
  stopok: ['Am Stopp gehalten', 'Full stop at sign'],
  train: ['Vom Zug erfasst', 'Hit by a train'],
  turnBad: ['Umkehren nicht geschafft', 'Turning round failed'],
  turnHint: ['Hinweis zum Umkehren', 'Tip on turning round'],
  turnMoves: ['Zu viele Züge', 'Too many moves'],
  turnok: ['Sauber abgebogen', 'Clean turn'],
  umkehrok: ['Vorbildlich umgekehrt', 'Turned round well'],
  vbspeed: ['Kein Schritttempo', 'Over walking pace'],
  wall: ['Hindernis gerammt', 'Hit an obstacle'],
  wiper: ['Wischer vergessen', 'Wipers off'],
  wrong: ['Auf der Gegenspur', 'In the oncoming lane'],
  wrongway: ['Falsche Richtung', 'Wrong way'],
  yellow: ['Bei Gelb gefahren', 'Went on amber'],
  yieldfast: ['Zu schnell vor Vorfahrt', 'Too fast at give-way'],
  zebra: ['Zebrastreifen missachtet', 'Ignored zebra crossing'],
  zebraok: ['Zebrastreifen beachtet', 'Let pedestrian cross'],
  closed: ['In gesperrte Straße', 'Into a closed road'],
  trapstop: ['Ohne Grund angehalten', 'Stopped for no reason'],
  tramblock: ['Gleise blockiert', 'Blocked the tram tracks'],
  tramleft: ['Tram links überholt', 'Overtook tram on left'],
  tramrow: ['Vorrang der Tram', "Ignored tram's priority"],
  tramstop: ['Zu schnell an der Tram', 'Too fast past the tram'],
  trapbrake: ['Unnötig hart gebremst', 'Braked hard for nothing'],
  trapok: ['Sperrung erkannt', 'Spotted the closed road'],
  jam: ['In den Stau gefahren', 'Drove into the queue'],
  jamblock: ['Kreuzung blockiert', 'Blocked the junction'],
  jamline: ['Über die Haltlinie', 'Past the stop line'],
  jamok: ['Vor dem Stau gewartet', 'Waited for room'],
  kerbLow: ['Absenkung zu schnell', 'Driveway kerb too fast'],
  kerbRamp: ['Auf den Gehweg gefahren', 'Drove onto the pavement'],
};

const TOO_LATE = ['Zu spät geblinkt', 'Indicated too late'];

export const TITLE_VARIANTS = {
  crash: [
    [/Radfahrer/, 'Radfahrer angefahren', 'Hit a cyclist'],
    [/^Haltendes/, 'Parkendes Auto gerammt', 'Hit a parked car'],
  ],
  door: [[/^Gegen/, 'Gegen Autotür gefahren', 'Hit a car door']],
  ind: [
    [/^Zu späte/, ...TOO_LATE],
    [/wieder aus$/, 'Blinker zu früh aus', 'Indicator off too soon'],
  ],
  kerb: [[/Fahrbahnbegrenzung/, 'Fahrbahnrand überfahren', 'Over the road edge']],
  kerbTouch: [[/Fahrbahnbegrenzung/, 'Fahrbahnrand berührt', 'Touched the road edge']],
  lcInd: [[/: zu späte/, ...TOO_LATE]],
  parkKerb: [[/berührt/, 'Bordstein berührt', 'Kerb touched']],
  pedhit: [[/^Kind/, 'Kind angefahren', 'Hit a child']],
  pednear: [[/^Kind/, 'Kind gefährdet', 'Endangered a child']],
  pullInd: [[/^Zu späte/, ...TOO_LATE]],
  rail: [[/leitplanke/i, 'Leitplanke berührt', 'Hit the crash barrier']],
  row: [[/Radfahrer/, 'Radfahrer übersehen', 'Ignored a cyclist']],
  sh: [
    [/Schulterblick nach links/, 'Links nicht geschaut', 'No left shoulder check'],
    [/Schulterblick nach rechts/, 'Rechts nicht geschaut', 'No right shoulder check'],
  ],
};

const ICON_CODES = {
  mirror: ['mir', 'lcMir', 'narrowMir', 'pullMir'],
  'shoulder-l': ['sh', 'lcSh', 'pullSh', 'bikeout'],
  'shoulder-r': ['bikecross'],
  eye: ['parkLook', 'revLook', 'boxOut'],
  indicator: [
    'ind',
    'indon',
    'indwrong',
    'indside',
    'indearly',
    'lcInd',
    'narrowInd',
    'parkInd',
    'pullInd',
    'rbexit',
    'rbind',
  ],
  speed: [
    'speed1',
    'speed2',
    'speed3',
    'abfast',
    'abslow',
    'slow',
    'dawdle',
    'lat',
    'bus',
    'busok',
    'tramstop',
    'rbfast',
    'rvlfast',
    'yieldfast',
    'vbspeed',
    'mergeslow',
    'exitslow',
    'parkFast',
    'revFast',
  ],
  priority: [
    'row',
    'rowH',
    'lookout',
    'prioyield',
    'narrow',
    'narrowok',
    'busout',
    'busoutok',
    'abcut',
    'pullcut',
    'mergeok',
    'jam',
    'jamblock',
    'jamok',
    'tramrow',
    'tramblock',
  ],
  signal: ['red', 'yellow', 'gpstop', 'gpok', 'rail', 'railok'],
  stop: ['stop', 'stopline', 'stopok', 'closed', 'trapstop', 'trapbrake', 'trapok', 'jamline'],
  lane: [
    'einordnen',
    'tramleft',
    'posL',
    'posR',
    'keepR',
    'keepright',
    'passR',
    'solid',
    'sperr',
    'gore',
    'auxend',
    'wrong',
    'wrongway',
    'bikelane',
    'advisory',
    'shoulder',
    'offroad',
  ],
  kerb: ['kerb', 'kerbTouch', 'parkKerb', 'island', 'kerbLow', 'kerbRamp'],
  pedestrian: ['zebra', 'zebraok', 'pedturn', 'pedturnok', 'pednear', 'pedhit', 'ball', 'ballok'],
  cyclist: ['bikegap', 'bikecut', 'bikefollow'],
  distance: ['narrowGap', 'followH', 'followQ', 'pullout', 'pullok', 'door', 'doorok'],
  'tt-lights': ['lights'],
  'tt-wiper': ['wiper'],
  'tt-park': ['parkHand'],
  gear: ['stall', 'coast', 'hirev', 'lorev'],
  'dir-brake': ['gb', 'gbok'],
  collision: ['crash', 'wall', 'train'],
  'dir-park': ['parkBad', 'parkMinor', 'parkok', 'boxBad', 'boxMinor', 'boxok'],
  'dir-uturn': ['revBad', 'revMinor', 'revok', 'turnBad', 'turnMoves', 'turnok', 'umkehrok'],
  'dir-roundabout': ['rbok'],
  siren: ['siren', 'sirenok'],
  route: ['nav', 'turnHint', 'timeout'],
  good: ['react'],
};

export const FAULT_ICON = Object.fromEntries(
  Object.entries(ICON_CODES).flatMap(([icon, codes]) => codes.map((code) => [code, icon])),
);

export const ICON_VARIANTS = {
  sh: [
    [/Schulterblick nach links/, 'shoulder-l'],
    [/Schulterblick nach rechts/, 'shoulder-r'],
  ],
  crash: [[/Radfahrer/, 'cyclist']],
  row: [[/Radfahrer/, 'cyclist']],
  rail: [[/leitplanke/i, 'collision']],
  kerb: [[/Fahrbahnbegrenzung/, 'lane']],
  kerbTouch: [[/Fahrbahnbegrenzung/, 'lane']],
};

const AREA_ICON = { VB: 'eye', FP: 'lane', GA: 'speed', KO: 'indicator', FB: 'gear' };

const NOTE_CODES = ['nav', 'turnHint', 'abfast', 'timeout'];

const SEVERITY = {
  good: ['Gut gemacht', 'Well done'],
  note: ['Hinweis, kein Fehler', 'Note, not a fault'],
  minor: ['Leichter Fehler', 'Minor fault'],
  serious: ['Schwerer Fehler', 'Serious fault'],
  fail: ['Prüfung wäre beendet', 'Test would end'],
};

const SHOW_MS = { good: 3000, note: 3500, minor: 4000, serious: 6000, fail: 7500 };

const firstClause = (text) =>
  String(text || '')
    .split(/:|\(| – |,/)[0]
    .trim();

export function faultTitle(f) {
  for (const [re, de, en] of TITLE_VARIANTS[f.code] || []) if (re.test(f.de || '')) return { de, en };
  const t = FAULT_TITLES[f.code];
  if (t) return { de: t[0], en: t[1] };
  return { de: firstClause(f.de), en: firstClause(f.en) };
}

function faultKind(f) {
  if (f.sev === 0) return NOTE_CODES.includes(f.code) ? 'note' : 'good';
  return ['good', 'minor', 'serious', 'fail'][Math.min(3, f.sev)];
}

export function faultIcon(f) {
  for (const [re, name] of ICON_VARIANTS[f.code] || []) if (re.test(f.de || '')) return name;
  if (FAULT_ICON[f.code]) return FAULT_ICON[f.code];
  if (faultKind(f) === 'note') return 'info';
  return AREA_ICON[f.cat] || 'alert';
}

export function faultLabel(f) {
  const kind = faultKind(f);
  const [de, en] = SEVERITY[kind];
  return { kind, de, en };
}

export function toastMs(f) {
  return SHOW_MS[faultKind(f)];
}

export function admitToast(shown, f, now) {
  if (!shown) return 'show';
  if (shown.code === f.code) return 'refresh';
  return shown.sev > f.sev && now - shown.t < toastMs(shown) ? 'drop' : 'show';
}
