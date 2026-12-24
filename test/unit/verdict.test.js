import test from 'node:test';
import assert from 'node:assert/strict';
import { EX, exSummary } from '../../js/sim/examiner.js';
import { LESSON_BY_ID } from '../../js/data/lessons.js';
import {
  JUDGE_RULE,
  NB,
  SHORT_DRIVE_M,
  areaResults,
  clockText,
  countText,
  driveVerdict,
  rankFaults,
} from '../../js/ui/verdict.js';
import { faultTitle } from '../../js/ui/faulttitles.js';

const plain = (text) => text.replaceAll(NB, ' ');
const fault = (sev, i, code = 'c' + sev) => ({ t: i, code, sev, cat: 'VB', de: code, en: code });

function examWith(serious, minor, fatal = 0) {
  const saved = [EX.faults, EX.t, EX.dist];
  const list = (n, sev) => Array.from({ length: n }, (_, i) => fault(sev, i, sev === 3 ? 'crash' : 'c' + sev));
  Object.assign(EX, { faults: [...list(serious, 2), ...list(minor, 1), ...list(fatal, 3)], t: 900, dist: 4000 });
  const summary = exSummary();
  const result = driveVerdict({ kind: 'exam', summary, fatal: EX.faults.find((f) => f.sev === 3) || null });
  [EX.faults, EX.t, EX.dist] = saved;
  return { verdict: summary.verdict, state: result.state, title: result.title, reason: result.reason.map(plain) };
}

const LIMITS = [
  [0, 0, 0, 'pass', 'Bestanden', 'Keine Fehler.', 'No faults.'],
  [0, 1, 0, 'pass', 'Bestanden', 'Kein schwerer Fehler, 1 leichter.', 'No serious fault, 1 minor.'],
  [0, 6, 0, 'pass', 'Bestanden', 'Kein schwerer Fehler, 6 leichte.', 'No serious fault, 6 minor.'],
  [
    0,
    7,
    0,
    'fail',
    'Nicht bestanden',
    '7 leichte Fehler. Bis zu 6 sind erlaubt.',
    '7 minor faults. Up to 6 are allowed.',
  ],
  [
    1,
    3,
    0,
    'border',
    'Knapp',
    '1 schwerer Fehler. In der echten Prüfung kann das schon zu viel sein.',
    '1 serious fault. In the real test this can already be too much.',
  ],
  [
    1,
    4,
    0,
    'fail',
    'Nicht bestanden',
    '1 schwerer und 4 leichte Fehler sind zusammen zu viel.',
    '1 serious fault and 4 minor faults are too many together.',
  ],
  [
    2,
    0,
    0,
    'fail',
    'Nicht bestanden',
    '2 schwere Fehler. Ab 2 schweren Fehlern werten wir die Fahrt als nicht bestanden.',
    '2 serious faults. From 2 serious faults we count the drive as not passed.',
  ],
  [
    0,
    0,
    1,
    'fail',
    'Nicht bestanden',
    'Zusammenstoß. In der echten Prüfung wäre die Fahrt hier zu Ende.',
    'Collision. In the real test the drive would end here.',
  ],
];

for (const [serious, minor, fatal, verdict, title, de, en] of LIMITS)
  test(`the result names the reason the judge used: ${serious} serious, ${minor} minor, ${fatal} fatal`, () => {
    const r = examWith(serious, minor, fatal);
    assert.equal(r.verdict, verdict);
    assert.equal(r.state, verdict);
    assert.equal(r.title[0], title);
    assert.deepEqual(r.reason, [de, en]);
  });

test('the written rule matches the judge: 6 minor pass, 1 serious with 3 minor is borderline', () => {
  for (const text of JUDGE_RULE) assert.match(text, /6[\s\S]*1[\s\S]*3/);
  assert.equal(examWith(0, 6).verdict, 'pass');
  assert.equal(examWith(0, 7).verdict, 'fail');
  assert.equal(examWith(1, 3).verdict, 'border');
  assert.equal(examWith(1, 4).verdict, 'fail');
});

test('praise is counted on its own and never changes the verdict', () => {
  const { faults } = EX;
  EX.faults = [fault(2, 1), fault(1, 2), fault(1, 3), ...[4, 5, 6, 7, 8].map((at) => fault(0, at))];
  const { good, light, severe, fatal, verdict } = exSummary();
  EX.faults = faults;
  assert.deepEqual([good, light, severe, fatal, verdict], [5, 2, 1, 0, 'border']);
});

test('a mock test that ended early gets no verdict', () => {
  const summary = { light: 0, severe: 2, fatal: 0, verdict: 'fail', time: 60, dist: 800 };
  const r = driveVerdict({ kind: 'exam', summary, incomplete: true });
  assert.equal(r.title[1], 'Ended early');
  assert.doesNotMatch(r.reason.join(), /schwer|serious/);
});

test('a drive under 300 m never claims there were no faults', () => {
  const texts = (o) => areaResults([], o).flatMap((a) => a.text);
  assert.deepEqual([...new Set(texts({ dist: SHORT_DRIVE_M - 1 }))], ['Zu kurz gefahren', 'Drive was too short']);
  assert.deepEqual([...new Set(texts({ dist: 4000, incomplete: true }))], ['Zu kurz gefahren', 'Drive was too short']);
  assert.deepEqual([...new Set(texts({ dist: SHORT_DRIVE_M }))], ['Keine Fehler', 'No faults']);
  const summary = { light: 0, severe: 0, fatal: 0, verdict: 'pass', time: 20, dist: 120 };
  assert.doesNotMatch(driveVerdict({ kind: 'free', summary }).reason.join(), /\bkeine|\bno faults|0/i);
  const intro = driveVerdict({ kind: 'lesson', summary, lesson: LESSON_BY_ID['first-drive'], completed: true });
  assert.doesNotMatch(intro.reason.join(), /keine Fehler|no faults/i);
});

for (const [serious, minor, de, en] of [
  [1, 1, '1 schwerer, 1 leichter Fehler', '1 serious fault, 1 minor fault'],
  [1, 2, '1 schwerer, 2 leichte Fehler', '1 serious fault, 2 minor faults'],
  [2, 1, '2 schwere, 1 leichter Fehler', '2 serious faults, 1 minor fault'],
  [3, 4, '3 schwere, 4 leichte Fehler', '3 serious faults, 4 minor faults'],
  [1, 0, '1 schwerer Fehler', '1 serious fault'],
  [0, 2, '2 leichte Fehler', '2 minor faults'],
])
  test(`the number of faults is right in both languages: ${serious} serious, ${minor} minor`, () => {
    assert.deepEqual(countText(serious, minor).map(plain), [de, en]);
  });

test('faults on a short drive are still shown in their area', () => {
  const areas = areaResults([fault(2, 1), fault(1, 2)], { dist: 100 });
  assert.equal(plain(areas[0].text[0]), '1 schwerer, 1 leichter Fehler');
  assert.equal(plain(areas[1].text[0]), 'Zu kurz gefahren');
});

test('the most important fault is the most serious one, then the most frequent one', () => {
  const list = [fault(1, 1, 'a'), fault(1, 2, 'b'), fault(1, 3, 'b'), fault(2, 9, 'z'), fault(0, 4, 'ok')];
  assert.deepEqual(
    rankFaults(list).map((g) => [g.fault.code, g.count]),
    [
      ['z', 1],
      ['b', 2],
      ['a', 1],
    ],
  );
});

test('the result page counts late and missing signals apart, and late ones together wherever they came', () => {
  const signal = (t, code, de) => ({ t, code, sev: 1, cat: 'KO', de, en: '' });
  const faults = [
    signal(1, 'lcInd', 'Fahrstreifenwechsel: unterlassene Fahrtrichtungsanzeige nach links'),
    signal(2, 'lcInd', 'Fahrstreifenwechsel: zu späte Fahrtrichtungsanzeige nach links'),
    signal(3, 'ind', 'Zu späte Fahrtrichtungsanzeige nach rechts'),
  ];
  assert.deepEqual(
    rankFaults(faults).map((g) => [g.count, faultTitle(g.fault).en]),
    [
      [2, 'Indicated too late'],
      [1, 'Lane change: no signal'],
    ],
  );
});

test('lesson and free practice results use singular and plural correctly', () => {
  const s = (light, severe, time = 61) => ({ light, severe, fatal: 0, verdict: 'pass', time, dist: 900 });
  const lesson = LESSON_BY_ID.rvl;
  const of = (summary) => driveVerdict({ kind: 'lesson', summary, lesson, completed: true });
  assert.deepEqual(of(s(0, 0)).reason, ['Rechts vor links: keine Fehler.', 'Priority from the right: no faults.']);
  assert.equal(plain(of(s(1, 0)).reason[1]), 'Priority from the right: 1 fault.');
  assert.equal(of(s(1, 0)).title[0], 'Fast geschafft');
  const free = driveVerdict({ kind: 'free', summary: s(1, 1, 190) });
  assert.deepEqual(free.reason.map(plain), ['2 Fehler in 3 Minuten.', '2 faults in 3 minutes.']);
  assert.deepEqual(driveVerdict({ kind: 'free', summary: s(1, 0) }).reason.map(plain), [
    '1 Fehler in 1 Minute.',
    '1 fault in 1 minute.',
  ]);
  assert.equal(clockText(500), '08:20');
});
