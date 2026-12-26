const key = (id, keys, icon, de, en, more = {}) => ({ id, keys, icon, de, en, ...more });

const SIDE = { left: -1, right: 1 };
const COACH_LINES = {
  gas: ['gas', 'speed', 'Gas geben', 'Press the gas'],
  steer: ['left', 'dir-straight', 'Sanft lenken', 'Steer gently', 'right'],
  brake: ['brake', 'stop', 'Sanft bremsen', 'Brake gently'],
};

function controlPrompt(s) {
  if (s.stalled) return key('stall', ['clutch'], 'tt-engine', 'Kupplung treten', 'Press clutch');
  if (s.hand && s.v < 0.1 && s.t > 1.5 && s.phase === 'drive' && !s.parkReversing && (s.manual || !s.lesson))
    return key('hand', ['hand'], 'tt-park', 'Handbremse lösen', 'Release handbrake');
  if (s.gearDenied > 0 && s.manual) return key('clutch', ['clutch'], 'gear', 'Erst kuppeln', 'Clutch first');
  if (s.gearDenied > 0) return key('gearstop', [], 'gear', 'Nur im Stand', 'Only when stopped');
  if (s.gearStep) return s.gearStep;
  if (s.manual && s.mg === 0 && s.v < 0.3 && s.t > 2)
    return key('first', ['clutch', 'gearUp'], 'gear', '1. Gang', '1st gear');
  if (s.lookBackDue) return key('lookback', ['shR'], 'eye', 'Nach hinten schauen', 'Look behind you');
  if (s.neutralGas) return key('neutral', [], 'gear', 'Gang N gewählt', 'Neutral selected');
  return null;
}

function dutyPrompt(s) {
  const side = SIDE[s.turn] || 0;
  if (s.mirrorDue) return key('mirror', ['mirror'], 'mirror', 'Spiegel prüfen', 'Check mirror');
  if (side && s.turnNear && !s.inJunction && Math.sign(s.ind) !== side)
    return side < 0
      ? key('ind', ['indL'], 'ind-l', 'Links blinken', 'Signal left', { side })
      : key('ind', ['indR'], 'ind-r', 'Rechts blinken', 'Signal right', { side });
  if (s.lookTurn === 'left')
    return key('look', ['shL'], 'shoulder-l', 'Schulterblick links', 'Look left', { side: -1 });
  if (s.lookTurn === 'right')
    return key('look', ['shR'], 'shoulder-r', 'Schulterblick rechts', 'Look right', { side: 1 });
  return null;
}

const testPrompt = (s) =>
  s.test
    ? key('test', ['test'], 'examiner', 'Probeprüfung hier starten', 'Start the mock test here', { press: true })
    : null;

function helpPrompt(s) {
  if (!s.hints) return null;
  const duty = dutyPrompt(s);
  if (duty) return duty;
  if (s.slowTo) return key('slow', ['brake'], 'speed', 'Auf ' + s.slowTo + ' abbremsen', 'Slow to ' + s.slowTo);
  const env = s.env || {};
  if ((env.dark || env.rain || env.fog) && !s.lights && s.t > 3)
    return key('lights', ['lights'], 'tt-lights', 'Licht an', 'Lights on');
  if (env.rain && !s.wiper && s.t > 5) return key('wiper', ['wiper'], 'tt-wiper', 'Wischer an', 'Wipers on');
  if (s.parkSet) return key('parkhand', ['hand'], 'tt-park', 'Handbremse anziehen', 'Set handbrake');
  return null;
}

function coachPrompt(step) {
  const line = COACH_LINES[step];
  if (!line) return null;
  const [action, icon, de, en, second] = line;
  return key('coach-' + step, second ? [action, second] : [action], icon, de, en, { step });
}

const looksPrompt = (s) => (s.looks ? key('looks', ['shL', 'mirror', 'shR'], 'eye', 'Umschauen', 'Look around') : null);

export function promptFor(s) {
  if (s.demo) return key('demo', ['pause'], 'info', 'Vorführung anhalten', 'Pause the demo');
  if (s.paused) return null;
  if (s.startsAt)
    return key('ready', ['gas'], 'speed', `Mit ${s.startsAt} km/h losfahren`, `Start at ${s.startsAt} km/h`);
  if (s.speedWarning) return key('speed', ['brake'], 'speed', 'Tempo reduzieren', 'Slow down');
  const test = testPrompt(s);
  if (test && s.test.arrived && !s.stalled) return test;
  const control = controlPrompt(s);
  if (control) return control;
  if (s.lesson) return s.lesson;
  const help = s.help ? helpPrompt(s) : null;
  return help || test || coachPrompt(s.coach) || looksPrompt(s) || (s.help && s.hints && (s.task || s.notice)) || null;
}

export function promptDone(prompt, s) {
  if (!prompt || !prompt.keys || !prompt.keys.length) return false;
  if (prompt.id === 'stall') return !s.stalled;
  if (prompt.id === 'hand') return !s.hand;
  if (prompt.id === 'first') return s.mg !== 0;
  if (prompt.id === 'mirror') return !s.mirrorDue && s.mirrorFresh;
  if (prompt.id === 'ind') return Math.sign(s.ind) === prompt.side;
  if (prompt.id === 'look') return !s.lookTurn;
  if (prompt.id === 'looks') return !!s.looked;
  if (prompt.id === 'lookback') return !!s.lookingBack;
  if (prompt.id === 'lights') return !!s.lights;
  if (prompt.id === 'wiper') return !!s.wiper;
  if (prompt.id === 'parkhand') return !!s.hand;
  if (prompt.step) return s.coachOk === prompt.step;
  if (prompt.lesson) return !s.fading && (!s.lesson || s.lesson.task !== prompt.task);
  return false;
}
