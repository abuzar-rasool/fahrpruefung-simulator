export const MODES = {
  exam: {
    name: ['Prüfungsfahrt', 'Test drive'],
    desc: ['Nur Ansagen, keine Hilfen, volle Wertung', 'Voice directions only, no aids, strict scoring'],
    tags: [
      ['Kein Navi', 'No sat-nav'],
      ['Strenge Wertung', 'Pass / Fail'],
    ],
    first: [
      'Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.',
      'We are starting the test drive. Please pull out when you are ready.',
    ],
    icon: '›',
  },
  demo: {
    name: ['Vorführfahrt', 'Demonstration drive'],
    desc: [
      'Automatische Beispielfahrt mit Spiegel- und Schulterblick',
      'Automatic demo drive with mirror and shoulder checks',
    ],
    tags: [],
    first: [
      'Vorführfahrt: Achte auf Blinker, Spiegel und Schulterblick.',
      'Demonstration: watch the indicators, mirror and shoulder checks.',
    ],
    icon: '▶',
  },
  train: {
    name: ['Üben & Lernen', 'Practice & Learn'],
    desc: [
      'Startort & Situation wählen oder Prüfungsstrecke mit Hilfen fahren',
      'Pick a spot & situation or drive the test route with aids',
    ],
    tags: [
      ['Karte & Situationen', 'Map & situations'],
      ['Navi & Tipps', 'Sat-nav & tips'],
    ],
    first: [
      'Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.',
      'Practice drive on the test route, with help. Pull out when you are ready.',
    ],
    icon: '›',
  },
  free: {
    name: ['Freie Fahrt', 'Free drive'],
    desc: [
      'Startort auf der Karte wählen & Situationen gezielt üben – kein Durchfallen',
      'Pick any start spot on the map & practise situations – no failing',
    ],
    tags: [
      ['Startort wählbar', 'Choose start spot'],
      ['Kein Durchfallen', 'No failing'],
    ],
    first: [
      'Freies Fahren. Bitte fahren Sie los, ich sage die Richtung an.',
      'Free practice. Pull out when ready, I will give directions.',
    ],
    icon: '›',
  },
};
export const PRACTICE_MODES = ['train', 'free'];
export const practiceModeOf = (mode) => (mode === 'free' ? 'free' : 'train');
export const modeOf = (mode) => MODES[mode] || MODES.exam;
export const OPENING_LINES = [MODES.exam.first, MODES.train.first, MODES.free.first];

const VERDICT = {
  pass: ['bestanden', 'passed'],
  border: ['knapp', 'borderline'],
  fail: ['nicht bestanden', 'not passed'],
};

export function continueLabel(opt) {
  const title = ['Prüfung starten', 'Start the test'];
  if (!opt.lastMode || !MODES[opt.lastMode])
    return {
      mode: 'exam',
      kicker: ['Bereit?', 'Ready?'],
      title,
      sub: ['Beim ersten Mal zeigen wir dir jeden Schritt', 'The first time, we show you every step'],
    };
  const last = opt.lastRun;
  const result = last && last.mode === 'exam' && VERDICT[last.verdict];
  return {
    mode: 'exam',
    kicker: ['Willkommen zurück', 'Welcome back'],
    title,
    sub: result ? ['Zuletzt ' + result[0], 'Last time ' + result[1]] : MODES.exam.name,
  };
}
