const SIDE = { links: 'left', rechts: 'right' };
const SIDE_DE = { left: 'links', right: 'rechts', straight: 'geradeaus' };
const SIDE_EN = { left: 'left', right: 'right', straight: 'straight on' };
const ORDINAL = { ersten: 1, zweiten: 2, dritten: 3, vierten: 4 };
const ORDINAL_EN = ['', '1st', '2nd', '3rd', '4th'];
const EXIT_DE = ['', 'Erste', 'Zweite', 'Dritte', 'Vierte'];
const EXIT_EN = ['', 'First', 'Second', 'Third', 'Fourth'];
const MANOEUVRE = {
  left: ['Links abbiegen', 'Turn left'],
  right: ['Rechts abbiegen', 'Turn right'],
  straight: ['Geradeaus fahren', 'Go straight on'],
};
const PLACE = {
  possible: ['Bei der nächsten Möglichkeit', 'At the next chance'],
  lights: ['An der Ampel', 'At the lights'],
  end: ['Am Ende der Straße', 'At the end of the road'],
  second: ['In die zweite Straße', 'Into the second road'],
  late: ['In dieser Spur bleiben', 'Stay in this lane'],
};
const ARROWS = ['left', 'right', 'straight', 'rb', 'exit', 'turn', 'laneL', 'laneR'];
const LANE_SIDE = { links: 'laneL', rechts: 'laneR' };
const INFO_MAX = 90;
const INFO_HEAD = 40;

const rule = (re, make) => ({ re, make });
const say = (re, k, de, en, subDe = '', subEn = '', urgent = false) => ({ re, k, de, en, subDe, subEn, urgent });

const LANE_MOVE =
  /^(?:Bitte|Danach) (?:ordnen Sie sich (gleich )?(links|rechts) ein|wechseln Sie (gleich )?einen Fahrstreifen nach (links|rechts))(, wir fahren geradeaus weiter| und fahren geradeaus weiter)?(?: und (biegen .+))?\.$/;

const DIRECTIONS = [
  rule(LANE_MOVE, (m) => ({
    k: LANE_SIDE[m[2] || m[4]],
    at: 'lane',
    one: !!m[4],
    straight: !!m[5],
    turn: m[6] ? parseDirection('Danach ' + m[6].replace(/^biegen /, 'biegen Sie ') + '.') : null,
  })),
  rule(/^(?:Bitte|Danach) biegen Sie bei der nächsten Möglichkeit (links|rechts) ab\.$/, (m) => ({
    k: SIDE[m[1]],
    at: 'possible',
  })),
  rule(/^(?:Bitte|Danach) halten Sie sich an der nächsten Gabelung (links|rechts)\.$/, (m) => ({
    k: SIDE[m[1]],
    at: 'fork',
  })),
  rule(/^(?:Bitte|Danach) biegen Sie an der nächsten (Kreuzung|Einmündung) nach (links|rechts) ab\.$/, (m) => ({
    k: SIDE[m[2]],
    at: 'next',
    place: m[1],
  })),
  rule(/^(?:Bitte|Danach) biegen Sie an der Ampel nach (links|rechts) ab\.$/, (m) => ({ k: SIDE[m[1]], at: 'lights' })),
  rule(/^(?:Bitte|Danach) biegen Sie am Ende der Straße nach (links|rechts) ab\.$/, (m) => ({
    k: SIDE[m[1]],
    at: 'end',
  })),
  rule(/^(?:Bitte|Danach) biegen Sie die zweite Straße (links|rechts) ab\.$/, (m) => ({ k: SIDE[m[1]], at: 'second' })),
  rule(/^(?:Bitte|Danach) verlassen Sie den Kreisverkehr an der (ersten|zweiten|dritten|vierten) Ausfahrt\.$/, (m) => ({
    k: 'rb',
    at: 'rb',
    n: ORDINAL[m[1]],
  })),
  rule(/^(?:Bitte|Danach) folgen Sie im Kreisverkehr der Beschilderung Richtung ([^.]+)\.$/, (m) => ({
    k: 'rb',
    at: 'rbTo',
    to: m[1],
  })),
  rule(/^(?:Bitte|Danach) folgen Sie dem Verlauf der Vorfahrtstraße\.$/, () => ({ k: 'follow', at: 'follow' })),
  rule(/^(?:Bitte|Danach) folgen Sie der Beschilderung zur Autobahn und fahren Sie auf\.$/, () => ({
    k: 'left',
    at: 'join',
  })),
  rule(/^(?:Bitte|Danach) fahren Sie an der nächsten (Kreuzung|Einmündung) geradeaus\.$/, (m) => ({
    k: 'straight',
    at: 'next',
    place: m[1],
  })),
  rule(/^Hier bitte (links|rechts) auf die Autobahn\.$/, (m) => ({ k: SIDE[m[1]], at: 'onto' })),
  rule(/^Bitte verlassen Sie die Autobahn an der nächsten Ausfahrt\.$/, () => ({ k: 'exit', at: 'exit' })),
  rule(
    /^Zu spät zum Einordnen\. Bleiben Sie in Ihrer Spur und (?:biegen Sie (links|rechts) ab|fahren Sie geradeaus), ich sage Ihnen danach den neuen Weg an\.$/,
    (m) => ({ k: m[1] ? SIDE[m[1]] : 'straight', at: 'late' }),
  ),
];

const SAYINGS = [
  say(
    /^(?:Wir beginnen mit der Prüfungsfahrt|Übungsfahrt auf der Prüfungsstrecke|Freies Fahren)\b/,
    'pull',
    'Bitte losfahren',
    'Please move off',
  ),
  say(
    /^Vorführfahrt:/,
    null,
    'Vorführfahrt',
    'Demonstration',
    'Auf Blinker, Spiegel, Schulterblick achten',
    'Watch indicators, mirror, shoulder checks',
  ),
  say(
    /^Bitte parken Sie rückwärts in die Parklücke/,
    'park',
    'Rückwärts einparken',
    'Reverse into the space',
    'Lücke rechts, zwischen zwei Autos',
    'Space on the right, between two cars',
  ),
  say(
    /^Nächste Aufgabe: Einparken\./,
    'park',
    'In die Lücke einparken',
    'Park in the bay',
    'Rechts, vorwärts oder rückwärts',
    'On the right, forwards or backwards',
  ),
  say(
    /^Danke\. Bitte parken Sie wieder aus/,
    'park',
    'Wieder ausparken',
    'Drive out again',
    'In gleicher Richtung weiter',
    'Go on in the same direction',
  ),
  say(
    /^Die Aufgabe lassen wir\. Bitte fahren Sie weiter\.$/,
    'straight',
    'Aufgabe entfällt',
    'Task left out',
    'Bitte weiterfahren',
    'Please drive on',
  ),
  say(
    /^Wir führen jetzt eine Gefahrbremsung durch\./,
    'gb',
    'Gefahrbremsung',
    'Emergency stop',
    'Auf 30 km/h, bei „Jetzt“ voll bremsen',
    'Reach 30 km/h, brake hard on "Jetzt"',
  ),
  say(/^Jetzt!$/, 'gb', 'Jetzt!', 'Now!', '', '', true),
  say(
    /^Nächste Aufgabe: Umkehren\./,
    'turn',
    'Umkehren',
    'Turn round',
    'An der nächsten Einmündung',
    'At the next side street',
  ),
  say(
    /^Nächste Aufgabe: Rückwärtsfahren um die Ecke\./,
    'turn',
    'Rückwärts um die Ecke',
    'Reverse round a corner',
    'Rechts vorbei, halten, rückwärts hinein',
    'Pass it, stop, reverse in',
  ),
  say(
    /^Kein Problem\. Bitte fahren Sie geradeaus weiter/,
    'straight',
    'Geradeaus weiter',
    'Straight on',
    'Am Ende der Strecke wenden wir',
    'We turn round at the end',
  ),
  say(
    /^Kein Problem, wir fahren anders weiter\./,
    null,
    'Kein Problem',
    'No problem',
    'Neuer Weg folgt',
    'New route coming',
  ),
  say(
    /^Ausfahrt verpasst\./,
    null,
    'Ausfahrt verpasst',
    'Missed the exit',
    'Zurück vor die Ausfahrt gesetzt',
    'Put back before the exit',
  ),
  say(
    /^Fahren Sie bitte bis zur nächsten Ausfahrt und dort ab\.$/,
    'exit',
    'Bis zur nächsten Ausfahrt',
    'On to the next exit',
    'Dort abfahren',
    'Leave there',
  ),
  say(/^An der nächsten Ausfahrt bitte raus\.$/, 'exit', 'Nächste Ausfahrt raus', 'Leave at the next exit'),
  say(
    /^Bitte wenden Sie, sobald es möglich ist\.$/,
    'turn',
    'Bitte wenden',
    'Please turn round',
    'Sobald es geht',
    'As soon as you can',
  ),
  say(/^Gleich endet die Karte\.$/, 'straight', 'Gleich endet die Karte', 'The map ends soon'),
  say(/^Wir fahren hier weiter\.$/, 'straight', 'Hier geht es weiter', 'We carry on here'),
  say(
    /^Die Gefahrbremsung lassen wir aus\./,
    null,
    'Gefahrbremsung entfällt',
    'Emergency stop skipped',
    'Bitte weiterfahren',
    'Please drive on',
  ),
  say(
    /^Danke\. Bitte fahren Sie weiter und folgen Sie dem Straßenverlauf\.$/,
    'straight',
    'Danke – weiterfahren',
    'Thanks – drive on',
    'Dem Straßenverlauf folgen',
    'Follow the road',
  ),
  say(/^Danke\. Bitte fahren Sie weiter\.$/, 'straight', 'Danke – weiterfahren', 'Thanks – drive on', '', ''),
  say(
    /^Sie sind an der Parklücke vorbeigefahren\./,
    null,
    'An der Lücke vorbei',
    'Passed the space',
    'Die Fahrt endet hier',
    'The drive ends here',
  ),
  say(/^Danke\. Damit ist die Prüfungsfahrt beendet\.$/, null, 'Prüfung beendet', 'Test finished', '', ''),
  say(
    /^Die Gefahrbremsung holen wir später nach\./,
    'straight',
    'Gefahrbremsung später',
    'Emergency stop later',
    'Bitte weiterfahren',
    'Please drive on',
  ),
  say(
    /^Die Prüfungszeit ist um\./,
    null,
    'Zeit um – bitte anhalten',
    'Time is up – please stop',
    'Rechts am Fahrbahnrand, wenn es sicher ist',
    'At the right-hand side, when it is safe',
  ),
  say(
    /^Die Aufgabe wurde nicht ausgeführt\./,
    null,
    'Aufgabe nicht ausgeführt',
    'Task not done',
    'Die Prüfung endet hier',
    'The test ends here',
  ),
  say(/^Die Aufgabe lassen wir\./, null, 'Aufgabe entfällt', 'Task skipped', 'Weg folgt', 'Directions will follow'),
  say(
    /^Bitte fahren Sie weiter\. Ich sage Ihnen den Weg an\.$/,
    'straight',
    'Weiterfahren',
    'Drive on',
    'Weg folgt',
    'Directions will follow',
  ),
  say(
    /^Bitte ordnen Sie sich links ein/,
    'left',
    'Links einordnen',
    'Get in the left-turn lane',
    'Links abbiegen nur von dort',
    'Turn left only from that lane',
  ),
  say(
    /^Sie sind im Linksabbiegestreifen\./,
    'right',
    'Zurück nach rechts',
    'Back to the right lane',
    'Falsche Spur für Ihren Weg',
    'Wrong lane for your way',
  ),
  say(/^Das ist eine Sackgasse\./, 'turn', 'Sackgasse', 'Dead end', 'Auto gewendet', 'Car turned round'),
  say(/^Hier endet die Karte\./, 'turn', 'Kartenende', 'End of the map', 'Auto gewendet', 'Car turned round'),
  say(
    /^Bitte wenden Sie, sobald es sicher möglich ist\./,
    'turn',
    'Bitte wenden',
    'Please turn round',
    'Sobald es sicher geht',
    'As soon as it is safe',
  ),
  say(
    /^Richtig, .+ Fahren Sie bitte geradeaus weiter\.$/,
    'straight',
    'Richtig – geradeaus',
    'Correct – straight on',
    'Schild beachtet',
    'You read the sign',
  ),
  say(
    /^Richtig, .+ Biegen Sie bitte hier nach links ab\.$/,
    'left',
    'Richtig – hier links',
    'Correct – left here',
    'Schild beachtet',
    'You read the sign',
  ),
  say(
    /^Richtig, .+ Biegen Sie bitte hier nach rechts ab\.$/,
    'right',
    'Richtig – hier rechts',
    'Correct – right here',
    'Schild beachtet',
    'You read the sign',
  ),
  say(
    /^Richtig, .+ Gut, so fahren wir weiter\.$/,
    'straight',
    'Richtig – weiter so',
    'Correct – carry on',
    'Schild beachtet',
    'You read the sign',
  ),
  say(
    /^Richtig, .+ Ich sage Ihnen den Weg neu an\.$/,
    'straight',
    'Richtig – neuer Weg folgt',
    'Correct – new route follows',
    'Schild beachtet',
    'You read the sign',
  ),
  say(
    /^Stau hinter der Kreuzung:/,
    'straight',
    'Stau hinter der Kreuzung',
    'Queue beyond the junction',
    'Nur mit Platz dahinter einfahren',
    'Enter only with room beyond',
  ),
];

function parseDirection(text) {
  for (const { re, make } of DIRECTIONS) {
    const m = text.match(re);
    if (m) return make(m);
  }
  return null;
}

const capital = (t) => t[0].toUpperCase() + t.slice(1);
const LANE_LINE = {
  laneL: ['Links einordnen', 'Get in the left lane'],
  laneR: ['Rechts einordnen', 'Get in the right lane'],
};
const ONE_LANE = {
  laneL: ['Eine Spur nach links', 'One lane to the left'],
  laneR: ['Eine Spur nach rechts', 'One lane to the right'],
};
const laneLine = (d) => (d.one ? ONE_LANE : LANE_LINE)[d.k];

function directionLine(d) {
  if (d.at === 'lane') return laneLine(d);
  const de = SIDE_DE[d.k];
  const en = SIDE_EN[d.k];
  if (d.at === 'possible') return ['Nächste Möglichkeit ' + de, 'Next available ' + en + ' turn'];
  if (d.at === 'fork') return ['An der Gabelung ' + de, 'At the fork: keep ' + en];
  if (d.at === 'next') return ['Nächste ' + d.place + ' ' + de, 'Next junction: ' + en];
  if (d.at === 'lights') return ['An der Ampel ' + de, 'At the lights: ' + en];
  if (d.at === 'end') return ['Am Ende ' + de, 'End of road: ' + en];
  if (d.at === 'second') return ['Zweite Straße ' + de, 'Second road: ' + en];
  if (d.at === 'rb') return ['Kreisverkehr: ' + d.n + '. Ausfahrt', 'Roundabout: ' + ORDINAL_EN[d.n] + ' exit'];
  if (d.at === 'rbTo') return ['Kreisverkehr: Richtung ' + d.to, 'Roundabout: to ' + d.to];
  if (d.at === 'follow') return ['Vorfahrtstraße folgen', 'Follow the priority road'];
  if (d.at === 'join') return ['Zur Autobahn', 'Join the Autobahn'];
  if (d.at === 'onto') return [capital(de) + ' auf die Autobahn', capital(en) + ' onto the Autobahn'];
  if (d.at === 'exit') return ['Nächste Ausfahrt nehmen', 'Take the next exit'];
  return d.k === 'straight'
    ? ['Spur halten, geradeaus', 'Stay in lane, go straight on']
    : ['Spur halten, ' + de + ' abbiegen', 'Stay in lane, turn ' + en];
}

function thenLane(d) {
  const [de, en] = laneLine(d);
  const lane = ['Danach ' + de[0].toLowerCase() + de.slice(1), 'Then ' + en[0].toLowerCase() + en.slice(1)];
  if (!d.turn) return lane;
  return [lane[0] + ', dann ' + SIDE_DE[d.turn.k], lane[1] + ', turn ' + SIDE_EN[d.turn.k]];
}
function thenLine(d) {
  if (d.at === 'lane') return thenLane(d);
  const de = SIDE_DE[d.k];
  const en = SIDE_EN[d.k];
  if (d.at === 'possible') return ['Danach nächste Möglichkeit ' + de, 'Then next available ' + en + ' turn'];
  if (d.at === 'fork') return ['Danach ' + de + ' halten', 'Then keep ' + en];
  if (d.at === 'next') return ['Danach nächste ' + d.place + ' ' + de, 'Then ' + en + ' at the next junction'];
  if (d.at === 'lights') return ['Danach an der Ampel ' + de, 'Then ' + en + ' at the lights'];
  if (d.at === 'end') return ['Danach am Ende ' + de, 'Then ' + en + ' at the end'];
  if (d.at === 'second') return ['Danach zweite Straße ' + de, 'Then second road ' + en];
  if (d.at === 'rb')
    return ['Danach Kreisverkehr, ' + d.n + '. Ausfahrt', 'Then roundabout, ' + ORDINAL_EN[d.n] + ' exit'];
  if (d.at === 'rbTo') return ['Danach Kreisverkehr Richtung ' + d.to, 'Then roundabout to ' + d.to];
  if (d.at === 'follow') return ['Danach Vorfahrtstraße folgen', 'Then follow the priority road'];
  if (d.at === 'join') return ['Danach zur Autobahn', 'Then join the Autobahn'];
  const [lineDe, lineEn] = directionLine(d);
  return ['Danach: ' + lineDe, 'Then: ' + lineEn];
}

function practiceLine(d) {
  if (d.at === 'lane') return [...laneLine(d), ...laneSub(d)];
  if (d.at === 'rb') return [EXIT_DE[d.n] + ' Ausfahrt', EXIT_EN[d.n] + ' exit', '', ''];
  if (d.at === 'rbTo') return ['Richtung ' + d.to, 'Towards ' + d.to, 'Im Kreisverkehr', 'At the roundabout'];
  if (d.at === 'fork')
    return [capital(SIDE_DE[d.k]) + ' halten', 'Keep ' + SIDE_EN[d.k], 'An der Gabelung', 'At the fork'];
  const place = d.at === 'next' ? ['An der nächsten ' + d.place, 'At the next junction'] : PLACE[d.at];
  return place ? [...MANOEUVRE[d.k], ...place] : [...directionLine(d), '', ''];
}

function practiceThen(d) {
  const side = d.k === 'left' || d.k === 'right';
  return side && d.at !== 'join' && d.at !== 'fork'
    ? ['Danach gleich ' + SIDE_DE[d.k], 'Then ' + d.k + ' straight away']
    : thenLine(d);
}

const laneSub = (d) => (d.straight ? ['Weiter geradeaus', 'Carry on straight'] : ['', '']);

function direction(d, then) {
  const [de, en] = directionLine(d);
  const late = d.at === 'late';
  const own = late ? ['Neuer Weg folgt', 'New route after that'] : d.at === 'lane' ? laneSub(d) : ['', ''];
  const [subDe, subEn] = then ? thenLine(then) : own;
  const [goDe, goEn, atDe, atEn] = practiceLine(d);
  const [nextDe, nextEn] = then ? practiceThen(then) : [atDe, atEn];
  const practice = { de: goDe, en: goEn, subDe: nextDe, subEn: nextEn };
  const thenK = then ? then.k : null;
  const [laterDe, laterEn] = then && d.at === 'lane' ? directionLine(then) : [];
  const later = laterDe ? { k: thenK, de: laterDe, en: laterEn } : null;
  return { kind: 'dir', k: d.k, n: d.n || 0, de, en, subDe, subEn, thenK, urgent: false, practice, later };
}

function stripParentheses(text) {
  let s = text;
  for (let before = ''; before !== s;) {
    before = s;
    s = s.replace(/\s*\([^()]*\)/g, '');
  }
  return s;
}

function cutAtWord(text, max) {
  const s = text.slice(0, max);
  const space = s.lastIndexOf(' ');
  return (space > 0 ? s.slice(0, space) : s).replace(/[,;:–\s]+$/, '') + '…';
}

export function condense(text) {
  let s = stripParentheses(text).trim();
  const end = s.search(/[.!?](\s|$)/);
  if (end > 0) s = s.slice(0, end);
  if (s.length > INFO_MAX) s = s.split(/ – |; /)[0];
  if (s.length > INFO_MAX && s.indexOf(': ') >= INFO_HEAD) s = s.slice(0, s.indexOf(': '));
  if (s.length > INFO_MAX && s.lastIndexOf(', ', INFO_MAX) > 0) s = s.slice(0, s.lastIndexOf(', ', INFO_MAX));
  if (s.length > INFO_MAX) s = cutAtWord(s, INFO_MAX - 1);
  return s;
}

export function shortInstruction(de, en, icon = '') {
  const one = parseDirection(de);
  if (one) return direction(one, null);
  const cut = de.indexOf('. Danach ');
  if (cut > 0) {
    const first = parseDirection(de.slice(0, cut + 1));
    const then = parseDirection(de.slice(cut + 2));
    if (first && then) return direction(first, then);
  }
  const saying = SAYINGS.find((q) => q.re.test(de));
  if (saying) {
    const { k, subDe, subEn, urgent } = saying;
    return { kind: 'say', k, n: 0, de: saying.de, en: saying.en, subDe, subEn, thenK: null, urgent };
  }
  if (icon === 'i')
    return {
      kind: 'info',
      k: 'info',
      n: 0,
      de: condense(de),
      en: condense(en),
      subDe: '',
      subEn: '',
      thenK: null,
      urgent: false,
    };
  return { kind: 'full', k: null, n: 0, de, en, subDe: '', subEn: '', thenK: null, urgent: false };
}

export function instructionArrow(s, icon = '') {
  if (s.k === 'follow') return icon === '↰' ? 'left' : icon === '↱' ? 'right' : 'straight';
  return ARROWS.includes(s.k) ? s.k : null;
}
