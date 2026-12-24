export const SAFETY_QUESTIONS = [
  {
    id: 'tread',
    about: ['Reifen', 'Tyres'],
    ask: ['Wann ist ein Reifen zu weit abgefahren?', 'When is a tyre worn too far?'],
    right: ['Wenn das Profil flacher als 1,6 mm ist', 'When the tread is less than 1.6 mm deep'],
    wrong: [
      ['Wenn die Radkappe fehlt', 'When the hubcap is missing'],
      ['Erst wenn er Luft verliert', 'Only when it loses air'],
    ],
    why: [
      '1,6 mm sind das Mindeste. Kleine Stege in den Rillen zeigen dir, wann es so weit ist.',
      '1.6 mm is the minimum. Small bars in the grooves show you when it is reached.',
    ],
  },
  {
    id: 'brake',
    about: ['Bremse', 'Brakes'],
    ask: ['Wie prüfen Sie die Fußbremse vor dem Losfahren?', 'How do you check the foot brake before you set off?'],
    right: [
      'Fest treten: Das Pedal gibt nicht langsam nach',
      'Press hard: the pedal must not slowly give way',
    ],
    wrong: [
      ['Nur schauen, ob das Pedal sauber ist', 'Just look whether the pedal is clean'],
      ['Erst bei hoher Geschwindigkeit bremsen', 'Wait and brake at high speed'],
    ],
    why: [
      'Sinkt das Pedal langsam ab, kann Bremsflüssigkeit fehlen. Dann nicht losfahren.',
      'If the pedal sinks slowly, brake fluid may be leaking. Do not set off then.',
    ],
  },
  {
    id: 'handbrake',
    about: ['Handbremse', 'Handbrake'],
    ask: ['Woran merken Sie, dass die Handbremse hält?', 'How can you tell that the handbrake holds?'],
    right: [
      'Beim vorsichtigen Anfahren bleibt das Auto stehen',
      'The car stays put when you gently try to pull away',
    ],
    wrong: [
      ['Die Kontrollleuchte ist aus', 'The warning light is off'],
      ['Der Motor wird leiser', 'The engine gets quieter'],
    ],
    why: [
      'Angezogen muss sie das Auto auch gegen etwas Gas halten. Leuchtet die Kontrolle, ist sie nur angezogen.',
      'It must hold the car even against a little gas. The light only says that it is on.',
    ],
  },
  {
    id: 'oil',
    about: ['Motoröl', 'Engine oil'],
    ask: ['Wann zeigt der Messstab den Ölstand richtig an?', 'When does the dipstick show the right oil level?'],
    right: [
      'Auto steht eben, Motor ist seit einigen Minuten aus',
      'Car on level ground, engine off for a few minutes',
    ],
    wrong: [
      ['Während der Motor läuft', 'While the engine is running'],
      ['Direkt nach dem Anhalten am Hang', 'Right after stopping on a slope'],
    ],
    why: [
      'Das Öl muss erst zurücklaufen. Der Stand gehört zwischen die beiden Marken.',
      'The oil has to run back first. The level belongs between the two marks.',
    ],
  },
  {
    id: 'coolant',
    about: ['Kühlmittel', 'Coolant'],
    ask: ['Wann dürfen Sie den Deckel des Kühlmittels öffnen?', 'When may you open the coolant cap?'],
    right: ['Wenn der Motor abgekühlt ist', 'When the engine has cooled down'],
    wrong: [
      ['Sofort nach einer langen Fahrt', 'Right after a long drive'],
      ['Nur bei laufendem Motor', 'Only while the engine is running'],
    ],
    why: [
      'Heißes Kühlmittel steht unter Druck und kann herausspritzen.',
      'Hot coolant is under pressure and can spray out.',
    ],
  },
  {
    id: 'oillight',
    about: ['Warnleuchte', 'Warning light'],
    ask: [
      'Während der Fahrt leuchtet das rote Ölkännchen. Was tun Sie?',
      'The red oil can lights up while you drive. What do you do?',
    ],
    right: ['Sicher anhalten und den Motor ausschalten', 'Stop safely and switch off the engine'],
    wrong: [
      ['Weiterfahren bis zur nächsten Tankstelle', 'Drive on to the next petrol station'],
      ['Weniger Gas geben und beobachten', 'Use less gas and keep an eye on it'],
    ],
    why: [
      'Rot heißt: Der Öldruck fehlt. Schon kurze Zeit kann den Motor zerstören.',
      'Red means there is no oil pressure. Even a short time can ruin the engine.',
    ],
  },
  {
    id: 'brakelights',
    about: ['Licht', 'Lights'],
    ask: ['Sie sind allein. Wie prüfen Sie die Bremslichter?', 'You are alone. How do you check the brake lights?'],
    right: [
      'Rückwärts vor eine Wand stellen, bremsen, Schein ansehen',
      'Park with your back to a wall, brake, look for the glow',
    ],
    wrong: [
      ['An der blauen Kontrollleuchte', 'By the blue indicator light'],
      ['Am Klicken des Blinkers', 'By the clicking of the indicator'],
    ],
    why: [
      'Eine Wand oder ein Schaufenster zeigt den Schein. Am sichersten ist es, wenn jemand hinter dem Auto schaut.',
      'A wall or a shop window shows the glow. Best of all, someone behind the car has a look.',
    ],
  },
  {
    id: 'mainbeam',
    about: ['Licht', 'Lights'],
    ask: ['Woran sehen Sie, dass das Fernlicht an ist?', 'How can you see that the main beam is on?'],
    right: ['An der blauen Kontrollleuchte', 'By the blue light on the dashboard'],
    wrong: [
      ['An der grünen Kontrollleuchte', 'By the green light on the dashboard'],
      ['An der roten Kontrollleuchte', 'By the red light on the dashboard'],
    ],
    why: [
      'Blau gehört zum Fernlicht. Blende ab, sobald dir jemand entgegenkommt.',
      'Blue stands for the main beam. Dip it as soon as someone comes towards you.',
    ],
  },
  {
    id: 'reflectors',
    about: ['Rückstrahler', 'Reflectors'],
    ask: ['Worauf achten Sie bei den Rückstrahlern?', 'What do you look for on the reflectors?'],
    right: ['Vorhanden, sauber und nicht gebrochen', 'In place, clean and not broken'],
    wrong: [
      ['Dass sie mit dem Licht angehen', 'That they come on with the lights'],
      ['Dass sie beim Bremsen heller werden', 'That they get brighter when you brake'],
    ],
    why: [
      'Sie leuchten nicht selbst, sie werfen fremdes Licht zurück. So sieht man auch ein dunkles Auto.',
      'They give no light of their own, they throw light back. That makes even a dark car visible.',
    ],
  },
  {
    id: 'steeringlock',
    about: ['Lenkung', 'Steering'],
    ask: ['Wie prüfen Sie das Lenkradschloss?', 'How do you check the steering lock?'],
    right: [
      'Zündung aus, Schlüssel ab, Lenkrad drehen, bis es einrastet',
      'Ignition off, key out, turn the wheel until it locks',
    ],
    wrong: [
      ['Beim Rollen den Schlüssel abziehen', 'Take the key out while the car is rolling'],
      ['Das Lenkrad bei laufendem Motor festhalten', 'Hold the wheel tight with the engine running'],
    ],
    why: [
      'Nur im Stand prüfen. Rastet die Lenkung beim Rollen ein, kannst du nicht mehr lenken.',
      'Check it only at a standstill. If it locks while rolling, you can no longer steer.',
    ],
  },
  {
    id: 'washer',
    about: ['Sicht', 'View'],
    ask: ['Was gehört im Winter in die Scheibenwaschanlage?', 'What goes into the windscreen washer in winter?'],
    right: ['Wasser mit Frostschutz für die Scheibe', 'Water with screenwash antifreeze'],
    wrong: [
      ['Nur klares Wasser', 'Plain water only'],
      ['Kühlmittel aus dem Motor', 'Coolant from the engine'],
    ],
    why: [
      'Klares Wasser gefriert in den Düsen oder auf der Scheibe, und du siehst nichts mehr.',
      'Plain water freezes in the jets or on the screen, and you cannot see any more.',
    ],
  },
];
