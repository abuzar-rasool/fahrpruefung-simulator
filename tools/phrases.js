// Lists every sentence the examiner can say, as JSON: [[german, english], ...]
const fs = require('fs'), vm = require('vm'), path = require('path'), dir = path.join(__dirname, '..');
const ctx = { console, Math, Float32Array, Float64Array, Infinity, isFinite, Object, Array, Set }; vm.createContext(ctx);
for (const f of ['core/util', 'core/map', 'sim/traffic', 'sim/examiner']) vm.runInContext(fs.readFileSync(path.join(dir, 'js', f + '.js'), 'utf8'), ctx, { filename: f });
const out = new Map(), add = (de, en) => out.set(de, en);
vm.runInContext('buildMap(); var LIST = []; for (const n of MAP.nodeList) for (const k in n.connMap) for (const c of n.connMap[k]) { const d = describe(n, c.in, c.out.id); if (d) LIST.push([d[0], d[1]]); }', ctx);
for (const [de, en] of vm.runInContext('LIST', ctx)) add(de, en);
const re = /(?:exSay|showInstr)\('((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'/g;
for (const f of ['sim/examiner.js', 'app/main.js', 'ui/hud.js', 'ui/menu.js', 'ui/report.js']) { const src = fs.readFileSync(path.join(dir, 'js', f), 'utf8'); let m; while ((m = re.exec(src))) add(m[1], m[2]); }
add('Freies Fahren. Bitte fahren Sie los, ich sage die Richtung an.', 'Free practice. Pull out when ready, I will give directions.');
add('Kein Problem, wir fahren anders weiter. Ich sage Ihnen den Weg an.', 'No problem, we will take another way. I will tell you where to go.');
add('Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.', 'No problem. Please drive straight on; we will turn round at the end of the road.');
add('Bitte fahren Sie an der nächsten Kreuzung geradeaus.', 'At the next junction, go straight on.');
add('Bitte fahren Sie an der nächsten Einmündung geradeaus.', 'At the next junction, go straight on.');
add('Hier bitte rechts auf die Autobahn.', 'Here, right onto the Autobahn.');
add('Hier bitte links auf die Autobahn.', 'Here, left onto the Autobahn.');
add('Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.', 'We are starting the test drive. Please pull out when you are ready.');
add('Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.', 'Practice drive on the test route, with help. Pull out when you are ready.');
console.log(JSON.stringify([...out]));
