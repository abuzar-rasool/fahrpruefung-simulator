export const TOPICS = [
  {
    id: 'autobahn',
    de: 'Autobahn',
    en: 'Autobahn',
    noteDe: 'Auffahren, einfädeln, fahren und rechtzeitig abfahren',
    noteEn: 'Join, merge, drive and leave in good time',
    goodDe: 'Tempo, Blinker und Schulterblick haben gepasst.',
    goodEn: 'Speed, indicator and shoulder check were right.',
    goals: {
      join: [
        ['Auf die Autobahn fahren', 'Zügig beschleunigen, links blinken, Schulterblick ({shL}), dann einfädeln.'],
        ['Join the Autobahn', 'Speed up briskly, signal left, check your shoulder ({shL}), then merge.'],
      ],
      leave: [
        ['Nächste Ausfahrt nehmen', 'Früh rechts blinken und erst auf dem Ausfahrstreifen bremsen.'],
        ['Take the next exit', 'Signal right early and brake only once you are in the exit lane.'],
      ],
      through: [
        ['Auf die Autobahn und wieder ab', 'Einfädeln, rechts bleiben und an der nächsten Ausfahrt abfahren.'],
        ['Onto the Autobahn and off again', 'Merge, keep right and leave at the next exit.'],
      ],
    },
  },
  {
    id: 'left',
    de: 'Links abbiegen mit Gegenverkehr',
    en: 'Left turns across oncoming traffic',
    noteDe: 'Zur Mitte einordnen, entgegenkommende Autos und Räder durchlassen',
    noteEn: 'Move to the middle, let oncoming cars and bikes pass',
    goodDe: 'Richtig eingeordnet und den Gegenverkehr beachtet.',
    goodEn: 'Well positioned, and you watched the oncoming traffic.',
    goals: {
      any: [
        ['Links abbiegen', 'Zur Mitte einordnen und den Gegenverkehr durchlassen.'],
        ['Turn left', 'Move towards the middle and let oncoming traffic pass.'],
      ],
    },
  },
  {
    id: 'right',
    de: 'Rechts abbiegen mit Rad und Fußgängern',
    en: 'Right turns with cyclists and pedestrians',
    noteDe: 'Schulterblick rechts, dann warten, bis der Weg frei ist',
    noteEn: 'Right shoulder check, then wait until the way is clear',
    goodDe: 'Geschaut, gewartet und sauber abgebogen.',
    goodEn: 'You looked, waited and turned cleanly.',
    goals: {
      any: [
        ['Rechts abbiegen', 'Schulterblick rechts ({shR}). Radfahrer und Fußgänger zuerst.'],
        ['Turn right', 'Check your right shoulder ({shR}). Cyclists and pedestrians go first.'],
      ],
    },
  },
  {
    id: 'rvl',
    de: 'Rechts vor links',
    en: 'Priority from the right',
    noteDe: 'Bremsbereit an die Kreuzung, rechts hat Vorfahrt',
    noteEn: 'Approach ready to brake, traffic from the right goes first',
    goodDe: 'Langsam herangefahren und rechts beachtet.',
    goodEn: 'You approached slowly and gave way to the right.',
    goals: {
      left: [
        ['Links abbiegen', 'Hier gilt rechts vor links. Langsam heranfahren und nach rechts schauen.'],
        ['Turn left', 'Traffic from the right goes first here. Approach slowly and look right.'],
      ],
      any: [
        ['Geradeaus über die Kreuzung', 'Hier gilt rechts vor links. Langsam heranfahren und nach rechts schauen.'],
        ['Straight across the junction', 'Traffic from the right goes first here. Approach slowly and look right.'],
      ],
    },
  },
  {
    id: 'roundabout',
    de: 'Kreisverkehr',
    en: 'Roundabouts',
    noteDe: 'Ohne Blinker hinein, mit Blinker hinaus',
    noteEn: 'No indicator going in, indicator coming out',
    goodDe: 'Vorfahrt beachtet und beim Ausfahren geblinkt.',
    goodEn: 'You gave way and signalled when leaving.',
    goals: {
      exit1: [
        ['Erste Ausfahrt nehmen', 'Der Verkehr im Kreis hat Vorfahrt. Rechts blinken, bevor du ausfährst.'],
        ['Take the first exit', 'Traffic in the roundabout goes first. Signal right before you leave.'],
      ],
      exit2: [
        ['Zweite Ausfahrt nehmen', 'Der Verkehr im Kreis hat Vorfahrt. Rechts blinken, bevor du ausfährst.'],
        ['Take the second exit', 'Traffic in the roundabout goes first. Signal right before you leave.'],
      ],
      exit3: [
        ['Dritte Ausfahrt nehmen', 'Der Verkehr im Kreis hat Vorfahrt. Rechts blinken, bevor du ausfährst.'],
        ['Take the third exit', 'Traffic in the roundabout goes first. Signal right before you leave.'],
      ],
      any: [
        ['Durch den Kreisverkehr', 'Der Verkehr im Kreis hat Vorfahrt. Rechts blinken, bevor du ausfährst.'],
        ['Through the roundabout', 'Traffic in the roundabout goes first. Signal right before you leave.'],
      ],
    },
  },
  {
    id: 'giveway',
    de: 'Stoppschild und Vorfahrt gewähren',
    en: 'Stop signs and giving way',
    noteDe: 'Halten, wo du musst, und eine echte Lücke abwarten',
    noteEn: 'Stop where you must and wait for a real gap',
    goodDe: 'Vorfahrt beachtet und eine gute Lücke genommen.',
    goodEn: 'You gave way and took a good gap.',
    goals: {
      stop: [
        ['Am Stoppschild anhalten', 'An der Linie ganz anhalten, auch wenn niemand kommt.'],
        ['Stop at the stop sign', 'Come to a full stop at the line, even if nobody is coming.'],
      ],
      any: [
        ['Vorfahrt gewähren', 'Langsam heranfahren und nach links und rechts schauen.'],
        ['Give way', 'Approach slowly and look left and right.'],
      ],
    },
  },
  {
    id: 'lanes',
    de: 'Ampel und Fahrstreifen',
    en: 'Traffic lights and lanes',
    noteDe: 'Früh in die richtige Spur, dann auf dein Signal achten',
    noteEn: 'Get into the right lane early, then watch your own signal',
    goodDe: 'Rechtzeitig eingeordnet und die Ampel beachtet.',
    goodEn: 'You chose your lane in time and obeyed the lights.',
    goals: {
      left: [
        ['An der Ampel links abbiegen', 'Früh in die Spur für Linksabbieger wechseln.'],
        ['Turn left at the lights', 'Move into the left-turn lane early.'],
      ],
      right: [
        ['An der Ampel rechts abbiegen', 'Auf die Pfeile schauen und die passende Spur wählen.'],
        ['Turn right at the lights', 'Look at the arrows and choose the lane that fits.'],
      ],
      any: [
        ['An der Ampel geradeaus', 'Auf die Pfeile schauen und die passende Spur wählen.'],
        ['Straight on at the lights', 'Look at the arrows and choose the lane that fits.'],
      ],
    },
  },
  {
    id: 'narrow',
    de: 'Engstellen und Hindernisse',
    en: 'Narrow places and obstacles',
    noteDe: 'Lieferwagen, geparkte Autos und Baustellen: warten oder vorbei?',
    noteEn: 'Vans, parked cars and roadworks: wait or pass?',
    goodDe: 'Gegenverkehr beachtet und mit Abstand vorbeigefahren.',
    goodEn: 'You watched oncoming traffic and passed with enough room.',
    goals: {
      van: [
        ['An einem Lieferwagen vorbeifahren', 'Gegenverkehr durchlassen, blinken und mit Abstand vorbei.'],
        ['Pass a parked van', 'Let oncoming traffic through, signal and pass with enough room.'],
      ],
      site: [
        ['An einer Baustelle vorbeifahren', 'Gegenverkehr durchlassen, blinken und mit Abstand vorbei.'],
        ['Pass roadworks', 'Let oncoming traffic through, signal and pass with enough room.'],
      ],
      any: [
        ['Durch eine Engstelle fahren', 'Gegenverkehr durchlassen, blinken und mit Abstand vorbei.'],
        ['Drive through a narrow place', 'Let oncoming traffic through, signal and pass with enough room.'],
      ],
    },
  },
  {
    id: 'zebra',
    de: 'Zebrastreifen',
    en: 'Zebra crossings',
    noteDe: 'Früh vom Gas und Fußgänger hinüberlassen',
    noteEn: 'Ease off early and let people cross',
    goodDe: 'Rechtzeitig gebremst und Fußgänger hinübergelassen.',
    goodEn: 'You slowed down in time and let people cross.',
    goals: {
      any: [
        ['Zebrastreifen voraus', 'Früh vom Gas und anhalten, wenn jemand hinüber will.'],
        ['Zebra crossing ahead', 'Ease off early and stop if somebody wants to cross.'],
      ],
    },
  },
  {
    id: 'country',
    de: 'Landstraße',
    en: 'Country roads',
    noteDe: 'Zügig beschleunigen, das Limit halten, rechtzeitig langsamer werden',
    noteEn: 'Speed up briskly, hold the limit, slow down in time',
    goodDe: 'Das Tempo hat zu Straße und Schildern gepasst.',
    goodEn: 'Your speed suited the road and the signs.',
    goals: {
      out: [
        ['Auf die Landstraße fahren', 'Auf das Tempolimit achten und dann zügig beschleunigen.'],
        ['Drive onto the country road', 'Watch for the speed limit, then speed up briskly.'],
      ],
      in: [
        ['Von der Landstraße in den Ort', 'Rechtzeitig langsamer werden.'],
        ['From the country road into town', 'Slow down in good time.'],
      ],
      any: [
        ['Auf der Landstraße fahren', 'So schnell wie erlaubt und weit voraus schauen.'],
        ['Drive on the country road', 'Keep to the limit and look far ahead.'],
      ],
    },
  },
  {
    id: 'basics',
    de: 'Grundfahraufgaben',
    en: 'Basic driving tasks',
    noteDe: 'Gefahrbremsung, umkehren, rückwärts um die Ecke, längs und quer einparken',
    noteEn: 'Emergency stop, turning round, reversing round a corner, parallel and bay parking',
    goodDe: 'Die Aufgabe ist geschafft.',
    goodEn: 'You did the task.',
    goals: {
      gb: [
        ['Gefahrbremsung', 'Der Prüfer sagt dir, wann du bremsen sollst.'],
        ['Emergency stop', 'The examiner tells you when to brake.'],
      ],
      turn: [
        ['Umkehren', 'Der Prüfer sagt dir, wo.'],
        ['Turn round', 'The examiner tells you where.'],
      ],
      rev: [
        ['Rückwärts um die Ecke fahren', 'Der Prüfer sagt dir, wo.'],
        ['Reverse round a corner', 'The examiner tells you where.'],
      ],
      park: [
        ['Rückwärts einparken', 'Der Prüfer sagt dir, wo.'],
        ['Reverse into a parking space', 'The examiner tells you where.'],
      ],
      box: [
        ['In eine Parklücke einfahren', 'Quer oder schräg zur Straße, vorwärts oder rückwärts.'],
        ['Park in a bay', 'At a right angle or slanted, forwards or backwards.'],
      ],
    },
  },
];

export const TOPIC_BY_ID = Object.fromEntries(TOPICS.map((topic) => [topic.id, topic]));

export const goalOf = (topic, kind) => topic.goals[kind] || topic.goals.any;
