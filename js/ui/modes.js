export const MODES = {
  exam: {
    name: ['Probeprüfung', 'Mock test'],
    first: [
      'Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.',
      'We are starting the test drive. Please pull out when you are ready.',
    ],
    icon: '›',
  },
  demo: {
    name: ['Vorführfahrt', 'Demo drive'],
    first: [
      'Vorführfahrt: Achte auf Blinker, Spiegel und Schulterblick.',
      'Demonstration: watch the indicators, mirror and shoulder checks.',
    ],
    icon: '▶',
  },
  train: {
    name: ['Probeprüfung mit Hinweisen', 'Mock test with hints'],
    first: [
      'Übungsfahrt auf der Prüfungsstrecke, mit Hilfen. Bitte fahren Sie los.',
      'Practice drive on the test route, with help. Pull out when you are ready.',
    ],
    icon: '›',
  },
  free: {
    name: ['Üben', 'Practise'],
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
export const ROAM_NAME = ['Frei fahren', 'Free roam'];
export const KEPT_NAME = ['Übung nach der Probeprüfung', 'Practice after the mock test'];
export function driveName({ mode, lesson, freeSpot = null }) {
  if (lesson) return [lesson.de, lesson.en];
  return mode === 'free' && freeSpot?.roam ? ROAM_NAME : modeOf(mode).name;
}
export const OPENING_LINES = [MODES.exam.first, MODES.train.first, MODES.free.first];
