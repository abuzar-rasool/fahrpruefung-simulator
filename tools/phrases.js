import fs from 'node:fs';
import path from 'node:path';
import { MAP, buildMap } from '../js/core/map.js';
import { describe, followingDirection, keepSide, nextPossibleTurn } from '../js/sim/examiner.js';
import { laneAfterTurn, laneSentence } from '../js/sim/lane-call.js';
import { SITUATIONS } from '../js/sim/situations.js';
import { trapPhrases } from '../js/sim/signtrap.js';
import { JAM_SAY } from '../js/sim/jam.js';
import { MODES } from '../js/ui/modes.js';

const dir = path.join(import.meta.dirname, '..');
const out = new Map();
const add = (de, en) => out.set(de, en);
function addDirection(de, en) {
  add(de, en);
  const following = followingDirection([de, en]);
  add(following[0], following[1]);
}
for (let seed = 1; seed <= 40; seed++) {
  MAP.seed = seed;
  MAP.built = false;
  buildMap();
  for (const n of MAP.nodeList)
    for (const k in n.connMap)
      for (const c of n.connMap[k]) {
        const d = describe(n, c.in, c.out.id);
        if (d) addDirection(d[0], d[1]);
      }
}
const ORD = [
  ['erste', 'first'],
  ['zweite', 'second'],
  ['dritte', 'third'],
  ['vierte', 'fourth'],
];
for (const [de, en] of ORD)
  addDirection(
    'Bitte verlassen Sie den Kreisverkehr an der ' + de + 'n Ausfahrt.',
    'At the roundabout, take the ' + en + ' exit.',
  );
for (const [de, en] of [
  ['links', 'left'],
  ['rechts', 'right'],
]) {
  addDirection(...nextPossibleTurn(en));
  addDirection(...keepSide(en === 'left' ? -1 : 1));
  add('Bitte biegen Sie die zweite Straße ' + de + ' ab.', 'Take the second road on the ' + en + '.');
  addDirection('Bitte biegen Sie an der Ampel nach ' + de + ' ab.', 'At the traffic lights, turn ' + en + '.');
  addDirection('Bitte biegen Sie am Ende der Straße nach ' + de + ' ab.', 'At the end of the road, turn ' + en + '.');
  for (const typ of ['Kreuzung', 'Einmündung'])
    addDirection(
      'Bitte biegen Sie an der nächsten ' + typ + ' nach ' + de + ' ab.',
      'At the next junction, turn ' + en + '.',
    );
}
for (const [de, en] of [
  ['biegen Sie links ab', 'turn left'],
  ['biegen Sie rechts ab', 'turn right'],
  ['fahren Sie geradeaus', 'go straight on'],
])
  add(
    'Zu spät zum Einordnen. Bleiben Sie in Ihrer Spur und ' + de + ', ich sage Ihnen danach den neuen Weg an.',
    'Too late to change lanes. Stay in your lane and ' + en + '; I will give you the new way after that.',
  );
const re = /(?:exSay|showInstr)\(\s*'((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'/g;
for (const f of [
  'sim/examiner.js',
  'sim/basictasks.js',
  'sim/box-task.js',
  'sim/exam-clock.js',
  'sim/drive.js',
  'app/main.js',
  'ui/hud.js',
  'ui/menu.js',
  'ui/report.js',
]) {
  const src = fs.readFileSync(path.join(dir, 'js', f), 'utf8');
  let m;
  while ((m = re.exec(src))) add(m[1], m[2]);
}
add(
  'Kein Problem, wir fahren anders weiter. Ich sage Ihnen den Weg an.',
  'No problem, we will take another way. I will tell you where to go.',
);
add(
  'Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.',
  'No problem. Please drive straight on; we will turn round at the end of the road.',
);
add('Bitte fahren Sie an der nächsten Kreuzung geradeaus.', 'At the next junction, go straight on.');
add('Bitte fahren Sie an der nächsten Einmündung geradeaus.', 'At the next junction, go straight on.');
add('Hier bitte rechts auf die Autobahn.', 'Here, right onto the Autobahn.');
add('Hier bitte links auf die Autobahn.', 'Here, left onto the Autobahn.');
for (const { first } of Object.values(MODES)) add(first[0], first[1]);
for (const sit of SITUATIONS) add(sit.de, sit.en);
for (const [de, en] of trapPhrases()) add(de, en);
add(JAM_SAY.de, JAM_SAY.en);
const addWords = ([de, en]) => add(de, en);
for (const side of [-1, 1]) {
  const outer = { side, outer: true };
  const [de, en] = side < 0 ? ['links', 'left'] : ['rechts', 'right'];
  const inner = { side, outer: false };
  addDirection(...nextPossibleTurn(en));
  addWords(laneSentence(outer, false));
  addWords(laneSentence(inner, false));
  addWords(laneAfterTurn(outer, null, false));
  for (const need of [outer, inner]) {
    addWords(laneSentence(need, true));
    addWords(laneAfterTurn(need, null, true));
  }
  for (const turn of [
    nextPossibleTurn(en),
    ['Bitte biegen Sie an der Ampel nach ' + de + ' ab.', 'At the traffic lights, turn ' + en + '.'],
    ['Bitte biegen Sie am Ende der Straße nach ' + de + ' ab.', 'At the end of the road, turn ' + en + '.'],
    ['Bitte biegen Sie an der nächsten Kreuzung nach ' + de + ' ab.', 'At the next junction, turn ' + en + '.'],
    ['Bitte biegen Sie an der nächsten Einmündung nach ' + de + ' ab.', 'At the next junction, turn ' + en + '.'],
  ])
    addWords(laneAfterTurn(outer, turn, false));
}
console.log(JSON.stringify([...out]));
