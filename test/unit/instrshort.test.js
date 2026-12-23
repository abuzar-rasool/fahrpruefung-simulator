import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { condense, instructionArrow, shortInstruction } from '../../js/ui/instrshort.js';
import { SITUATIONS } from '../../js/sim/situations.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const LINE = 32;
const SUB = 44;
const INFO = 90;
const PHRASES = JSON.parse(
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'phrases.js')], { encoding: 'utf8' }),
);
const SITUATION_TEXT = new Set(SITUATIONS.map((s) => s.de));
const iconFor = (de) => (SITUATION_TEXT.has(de) ? 'i' : '');
const fits = (s) => {
  const line = s.kind === 'info' ? INFO : LINE;
  return [s.de, s.en].every((t) => t.length <= line) && [s.subDe, s.subEn].every((t) => t.length <= SUB);
};

test('every sentence the examiner can say gets a short card text of at most two lines in both languages', () => {
  const long = [];
  for (const [de, en] of PHRASES) {
    const s = shortInstruction(de, en, iconFor(de));
    if (s.kind === 'full' || !fits(s) || !s.de || !s.en) long.push(de);
  }
  assert.deepEqual(long, [], 'add a short form to js/ui/instrshort.js for the new sentences');
});

test('a turn at the next junction, at the lights, at the end of the road and the second road each become a short line with an arrow', () => {
  const cases = [
    [
      'Bitte biegen Sie an der nächsten Kreuzung nach rechts ab.',
      'right',
      'Nächste Kreuzung rechts',
      'Next junction: right',
    ],
    [
      'Bitte biegen Sie an der nächsten Einmündung nach links ab.',
      'left',
      'Nächste Einmündung links',
      'Next junction: left',
    ],
    ['Bitte biegen Sie an der Ampel nach links ab.', 'left', 'An der Ampel links', 'At the lights: left'],
    ['Bitte biegen Sie am Ende der Straße nach rechts ab.', 'right', 'Am Ende rechts', 'End of road: right'],
    [
      'Bitte biegen Sie bei der nächsten Möglichkeit links ab.',
      'left',
      'Nächste Möglichkeit links',
      'Next available left turn',
    ],
    [
      'Bitte halten Sie sich an der nächsten Gabelung rechts.',
      'right',
      'An der Gabelung rechts',
      'At the fork: keep right',
    ],
    ['Bitte biegen Sie die zweite Straße links ab.', 'left', 'Zweite Straße links', 'Second road: left'],
  ];
  for (const [de, k, shortDe, shortEn] of cases) {
    const s = shortInstruction(de, 'full English sentence', '');
    assert.equal(s.kind, 'dir', de);
    assert.equal(s.k, k, de);
    assert.equal(s.de, shortDe);
    assert.equal(s.en, shortEn);
    assert.equal(instructionArrow(s), k);
  }
});

test('a second direction after a fork or a missing street name is short too', () => {
  const first = 'Bitte biegen Sie am Ende der Straße nach rechts ab. ';
  const possible = shortInstruction(first + 'Danach biegen Sie bei der nächsten Möglichkeit links ab.', '', '');
  assert.deepEqual(
    [possible.kind, possible.subDe, possible.subEn],
    ['dir', 'Danach nächste Möglichkeit links', 'Then next available left turn'],
  );
  const fork = shortInstruction(first + 'Danach halten Sie sich an der nächsten Gabelung links.', '', '');
  assert.deepEqual([fork.subDe, fork.subEn, fork.thenK], ['Danach links halten', 'Then keep left', 'left']);
  const alone = shortInstruction('Bitte halten Sie sich an der nächsten Gabelung links.', '', '');
  assert.deepEqual(
    [alone.practice.de, alone.practice.en, alone.practice.subDe],
    ['Links halten', 'Keep left', 'An der Gabelung'],
  );
});

test('every roundabout exit becomes the exit number with the number on the arrow', () => {
  const words = ['ersten', 'zweiten', 'dritten', 'vierten'];
  const english = ['1st', '2nd', '3rd', '4th'];
  words.forEach((word, i) => {
    const s = shortInstruction('Bitte verlassen Sie den Kreisverkehr an der ' + word + ' Ausfahrt.', '', '');
    assert.equal(s.k, 'rb');
    assert.equal(s.n, i + 1);
    assert.equal(s.de, 'Kreisverkehr: ' + (i + 1) + '. Ausfahrt');
    assert.equal(s.en, 'Roundabout: ' + english[i] + ' exit');
  });
  const town = shortInstruction('Bitte folgen Sie im Kreisverkehr der Beschilderung Richtung Altdorf.', '', '');
  assert.deepEqual([town.k, town.de, town.en], ['rb', 'Kreisverkehr: Richtung Altdorf', 'Roundabout: to Altdorf']);
});

test('following the priority road, joining and leaving the Autobahn and going straight on get their own short forms', () => {
  const follow = shortInstruction('Bitte folgen Sie dem Verlauf der Vorfahrtstraße.', '', '↱');
  assert.deepEqual([follow.de, follow.en], ['Vorfahrtstraße folgen', 'Follow the priority road']);
  assert.equal(instructionArrow(follow, '↱'), 'right');
  assert.equal(instructionArrow(follow, '↰'), 'left');
  assert.equal(instructionArrow(follow, ''), 'straight');
  const join = shortInstruction('Bitte folgen Sie der Beschilderung zur Autobahn und fahren Sie auf.', '', '');
  assert.deepEqual([join.de, join.en], ['Zur Autobahn', 'Join the Autobahn']);
  const onto = shortInstruction('Hier bitte rechts auf die Autobahn.', '', '');
  assert.deepEqual([onto.k, onto.de, onto.en], ['right', 'Rechts auf die Autobahn', 'Right onto the Autobahn']);
  const leave = shortInstruction('Bitte verlassen Sie die Autobahn an der nächsten Ausfahrt.', '', '↱');
  assert.deepEqual([leave.k, leave.de, leave.en], ['exit', 'Nächste Ausfahrt nehmen', 'Take the next exit']);
  const straight = shortInstruction('Bitte fahren Sie an der nächsten Kreuzung geradeaus.', '', '');
  assert.deepEqual(
    [straight.k, straight.de, straight.en],
    ['straight', 'Nächste Kreuzung geradeaus', 'Next junction: straight on'],
  );
});

test('a too-late lane change keeps the direction big and the new route small', () => {
  const s = shortInstruction(
    'Zu spät zum Einordnen. Bleiben Sie in Ihrer Spur und biegen Sie links ab, ich sage Ihnen danach den neuen Weg an.',
    '',
    '↰',
  );
  assert.deepEqual([s.k, s.de, s.en], ['left', 'Spur halten, links abbiegen', 'Stay in lane, turn left']);
  assert.deepEqual([s.subDe, s.subEn], ['Neuer Weg folgt', 'New route after that']);
  const straight = shortInstruction(
    'Zu spät zum Einordnen. Bleiben Sie in Ihrer Spur und fahren Sie geradeaus, ich sage Ihnen danach den neuen Weg an.',
    '',
    '',
  );
  assert.equal(straight.k, 'straight');
});

test('a paired direction shows the first turn big and the second as a short then-line', () => {
  const first = PHRASES.filter(([de]) => de.startsWith('Bitte ') && shortInstruction(de, '', '').kind === 'dir');
  const then = PHRASES.filter(([de]) => de.startsWith('Danach '));
  assert.ok(then.length > 5, 'tools/phrases.js lists the following directions');
  for (const [de, en] of first)
    for (const [thenDe, thenEn] of then) {
      const s = shortInstruction(de + ' ' + thenDe, en + ' ' + thenEn, '');
      const alone = shortInstruction(de, en, '');
      const next = shortInstruction(thenDe, thenEn, '');
      assert.equal(s.kind, 'dir', de + ' ' + thenDe);
      assert.equal(s.de, alone.de);
      assert.equal(s.thenK, next.k);
      assert.match(s.subDe, /^Danach /);
      assert.match(s.subEn, /^Then /);
      assert.ok(fits(s), s.subDe + ' / ' + s.subEn);
    }
  const s = shortInstruction(
    'Bitte biegen Sie an der Ampel nach links ab. Danach verlassen Sie den Kreisverkehr an der zweiten Ausfahrt.',
    '',
    '',
  );
  assert.deepEqual([s.subDe, s.subEn], ['Danach Kreisverkehr, 2. Ausfahrt', 'Then roundabout, 2nd exit']);
});

test('the test start, parking, emergency stop, "Jetzt!", the turn-round tasks and the end of the test have short cards', () => {
  const said = (start) => {
    const found = PHRASES.find(([de]) => de.startsWith(start));
    assert.ok(found, start);
    return shortInstruction(found[0], found[1], '');
  };
  assert.equal(said('Wir beginnen mit der Prüfungsfahrt').de, 'Bitte losfahren');
  assert.equal(said('Bitte parken Sie rückwärts').k, 'park');
  assert.deepEqual([said('Wir führen jetzt eine Gefahrbremsung').k, said('Wir führen').en], ['gb', 'Emergency stop']);
  const now = said('Jetzt!');
  assert.deepEqual([now.de, now.en, now.urgent], ['Jetzt!', 'Now!', true]);
  assert.equal(said('Nächste Aufgabe: Umkehren').de, 'Umkehren');
  assert.equal(said('Nächste Aufgabe: Rückwärtsfahren').de, 'Rückwärts um die Ecke');
  assert.equal(said('Danke. Damit ist die Prüfungsfahrt beendet').en, 'Test finished');
});

test('a sentence the shortener does not know is shown in full', () => {
  const de = 'Bitte halten Sie am rechten Fahrbahnrand an.';
  const en = 'Please pull over on the right.';
  const s = shortInstruction(de, en, '›');
  assert.deepEqual([s.kind, s.k, s.de, s.en, s.subDe], ['full', null, de, en, '']);
});

test('a situation explanation is cut to its first clause, without the StVO paragraph, and fits two lines', () => {
  for (const sit of SITUATIONS) {
    const s = shortInstruction(sit.de, sit.en, 'i');
    assert.equal(s.kind, 'info');
    for (const t of [s.de, s.en]) {
      assert.ok(t.length <= INFO, t);
      assert.doesNotMatch(t, /[()§]/, t);
      assert.ok(t.length >= 20, t);
    }
  }
  assert.equal(
    condense(
      'Beim Abbiegen haben Fußgänger, die die Straße überqueren, in die Sie einbiegen, Vorrang (§ 9 Abs. 3 StVO). Warten Sie.',
    ),
    'Beim Abbiegen haben Fußgänger, die die Straße überqueren, in die Sie einbiegen, Vorrang',
  );
  assert.equal(
    condense('When you turn, pedestrians have priority (§ 9 (3) StVO). Wait.'),
    'When you turn, pedestrians have priority',
  );
});

test('a full stop inside "30 km/h. Auf" or "§ 9 Abs. 3" does not split a sentence into two directions', () => {
  const gb = PHRASES.find(([de]) => de.includes('30 km/h. Auf'));
  assert.ok(gb);
  assert.equal(shortInstruction(gb[0], gb[1], '').kind, 'say');
  const s = shortInstruction(
    'Bitte biegen Sie an der Ampel nach links ab (§ 9 Abs. 3 StVO). Danach kommt eine Baustelle.',
    '',
    '',
  );
  assert.equal(s.kind, 'full');
  const half = shortInstruction('Bitte biegen Sie an der Ampel nach links ab. Danach kommt eine Baustelle.', '', '');
  assert.equal(half.kind, 'full');
});

test('every spoken direction has an arrow, in practice and in the test drive', () => {
  const directions = [
    ['Bitte biegen Sie an der Ampel nach links ab.', ''],
    ['Bitte verlassen Sie den Kreisverkehr an der zweiten Ausfahrt.', ''],
    ['Bitte folgen Sie dem Verlauf der Vorfahrtstraße.', ''],
    ['Bitte verlassen Sie die Autobahn an der nächsten Ausfahrt.', '↱'],
    ['Hier bitte rechts auf die Autobahn.', '↱'],
    ['Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.', '›'],
  ];
  for (const [de, icon] of directions) {
    const s = shortInstruction(de, '', icon);
    assert.ok(instructionArrow(s, icon), de);
  }
});

test('practice shows the manoeuvre first and the place below it', () => {
  const lines = (de, icon = '') => Object.values(shortInstruction(de, '', icon).practice);
  assert.deepEqual(lines('Bitte biegen Sie an der Ampel nach rechts ab.', '↱'), [
    'Rechts abbiegen',
    'Turn right',
    'An der Ampel',
    'At the lights',
  ]);
  assert.deepEqual(lines('Bitte verlassen Sie den Kreisverkehr an der zweiten Ausfahrt.', '↻2'), [
    'Zweite Ausfahrt',
    'Second exit',
    '',
    '',
  ]);
  assert.deepEqual(
    lines(
      'Bitte biegen Sie an der nächsten Kreuzung nach links ab. Danach biegen Sie an der nächsten Einmündung nach rechts ab.',
    ),
    ['Links abbiegen', 'Turn left', 'Danach gleich rechts', 'Then right straight away'],
  );
});

test('every practice line fits the direction card', () => {
  for (const [de, en] of PHRASES) {
    const s = shortInstruction(de, en, iconFor(de));
    if (!s.practice) continue;
    const { practice: p } = s;
    assert.ok(
      [p.de, p.en].every((t) => t && t.length <= LINE),
      p.de + ' / ' + p.en,
    );
    assert.ok(
      [p.subDe, p.subEn].every((t) => t.length <= SUB),
      p.subDe + ' / ' + p.subEn,
    );
  }
});
