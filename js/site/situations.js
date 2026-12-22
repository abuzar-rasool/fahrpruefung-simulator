export const PRACTICE = {
  priority: '?town=offenbach&city=1&lesson=rvl',
  moving: '?town=offenbach&city=1&lesson=pull-out',
  places: '?town=offenbach&city=1&go=picker',
};

export const SITUATIONS = [
  {
    id: 'stop',
    picture: 'stop.webp',
    street: 'Offenbach',
    alt: ['Kreuzung mit Stoppschild, kein Auto kommt', 'Junction with a stop sign, no car coming'],
    ask: ['Stoppschild. Es kommt niemand.', 'A stop sign. Nobody is coming.'],
    answers: [
      { say: ['Langsam über die Linie rollen', 'Roll slowly across the line'], right: false },
      { say: ['Ganz anhalten, dann fahren', 'Stop completely, then go'], right: true },
    ],
    why: [
      'Am Stoppschild müssen die Räder stehen, auch wenn die Straße leer ist.',
      'At a stop sign the wheels must stand still, even if the road is empty.',
    ],
    line: ['Stopp überrollt', 'Rolled a stop'],
    practice: 'places',
  },
  {
    id: 'right',
    picture: 'right.webp',
    street: 'Offenbach',
    alt: [
      'Kreuzung ohne Schilder, von rechts kommt ein silbernes Auto',
      'Junction without signs, a silver car is coming from the right',
    ],
    ask: ['Kein Schild, keine Ampel. Von rechts kommt ein Auto.', 'No sign, no lights. A car comes from the right.'],
    answers: [
      { say: ['Ich warte, das Auto fährt zuerst', 'I wait, the car goes first'], right: true },
      { say: ['Ich fahre, ich bin zuerst da', 'I go, I am here first'], right: false },
    ],
    why: [
      'Ohne Schild und Ampel gilt rechts vor links. Wer zuerst da ist, spielt keine Rolle.',
      'Without signs or lights, traffic from the right goes first. Who gets there first does not matter.',
    ],
    line: ['Vorfahrt genommen', 'Ignored priority'],
    practice: 'priority',
  },
  {
    id: 'zebra',
    picture: 'zebra.webp',
    street: 'Buchhügelallee',
    alt: [
      'Zebrastreifen, eine Frau tritt vom rechten Gehweg auf die Straße',
      'Zebra crossing, a woman steps off the pavement on the right',
    ],
    ask: ['Am Zebrastreifen geht eine Frau los.', 'A woman starts to walk across the zebra crossing.'],
    answers: [
      { say: ['Weiterfahren, sie ist noch am Rand', 'Keep going, she is still at the edge'], right: false },
      { say: ['Anhalten und sie gehen lassen', 'Stop and let her cross'], right: true },
    ],
    why: [
      'Wer am Zebrastreifen erkennbar gehen will, hat Vorrang. Fahr langsam heran und halte an.',
      'Anyone who clearly wants to use a zebra crossing goes first. Approach slowly and stop.',
    ],
    line: ['Zebra übersehen', 'Missed the zebra'],
    practice: 'places',
  },
  {
    id: 'turn',
    picture: 'look/12.webp',
    turns: [12, 19],
    street: 'Buchhügelallee',
    alt: ['Blick nach vorn rechts, der Außenspiegel ist leer', 'View to the front right, the door mirror is empty'],
    altAfter: ['Neben der Beifahrertür fährt ein Rad', 'A cyclist is riding next to the passenger door'],
    ask: [
      'Du willst rechts abbiegen. Blinker an, Spiegel leer.',
      'You want to turn right. Indicator on, mirror empty.',
    ],
    answers: [
      { say: ['Jetzt abbiegen', 'Turn now'], right: false },
      { say: ['Erst über die rechte Schulter schauen', 'Look over my right shoulder first'], right: true },
    ],
    why: [
      'Neben dir fährt ein Rad. Der Spiegel zeigt es nicht, nur der Schulterblick.',
      'There is a cyclist next to you. The mirror does not show it. Only the shoulder check does.',
    ],
    line: ['Schulterblick fehlt', 'No shoulder check'],
    practice: 'moving',
  },
];

export function closing(mistakes) {
  if (!mistakes) return ['Null Fehler. Das geht auch bei Regen.', 'No mistakes. Now try it in the rain.'];
  return [
    'Vielen Dank für ' + (mistakes === 1 ? 'deinen Fehler!' : 'deine Fehler!'),
    'Thank you for your ' + (mistakes === 1 ? 'mistake!' : 'mistakes!'),
  ];
}
