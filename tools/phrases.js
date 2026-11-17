// Lists every sentence the examiner can say, as JSON: [[german, english], ...]
import fs from 'node:fs';
import path from 'node:path';
import { MAP, buildMap } from '../js/core/map.js';
import { describe } from '../js/sim/examiner.js';
import { SITUATIONS } from '../js/sim/situations.js';

const dir = path.join(import.meta.dirname, '..');
const out = new Map(), add = (de, en) => out.set(de, en);
// every junction instruction the examiner can give in a town
buildMap();
for (const n of MAP.nodeList) for (const k in n.connMap) for (const c of n.connMap[k]) { const d = describe(n, c.in, c.out.id); if (d) add(d[0], d[1]); }
const re = /(?:exSay|showInstr)\('((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'/g;
for (const f of ['sim/examiner.js', 'sim/basictasks.js', 'app/main.js', 'ui/hud.js', 'ui/menu.js', 'ui/report.js']) { const src = fs.readFileSync(path.join(dir, 'js', f), 'utf8'); let m; while ((m = re.exec(src))) add(m[1], m[2]); }
add('Freies Fahren. Bitte fahren Sie los, ich sage die Richtung an.', 'Free practice. Pull out when ready, I will give directions.');
add('Kein Problem, wir fahren anders weiter. Ich sage Ihnen den Weg an.', 'No problem, we will take another way. I will tell you where to go.');
add('Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.', 'No problem. Please drive straight on; we will turn round at the end of the road.');
add('Bitte fahren Sie an der nächsten Kreuzung geradeaus.', 'At the next junction, go straight on.');
add('Bitte fahren Sie an der nächsten Einmündung geradeaus.', 'At the next junction, go straight on.');
add('Hier bitte rechts auf die Autobahn.', 'Here, right onto the Autobahn.');
add('Hier bitte links auf die Autobahn.', 'Here, left onto the Autobahn.');
add('Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.', 'We are starting the test drive. Please pull out when you are ready.');
add('Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.', 'Practice drive on the test route, with help. Pull out when you are ready.');
// the explanations after a right-of-way situation (practice drives)
for (const sit of SITUATIONS) add(sit.de, sit.en);
console.log(JSON.stringify([...out]));
