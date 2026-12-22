import { MODES } from './modes.js';

const key = (id, keys, icon, de, en, more = {}) => ({ id, keys, icon, de, en, ...more });
const text = (id, de, en) => ({ id, text: { de, en } });

const SIDE = { left: -1, right: 1 };

function controlPrompt(s) {
  if (s.stalled) return key('stall', ['clutch'], 'tt-engine', 'Kupplung treten', 'Press clutch');
  if (s.hand && s.v < 0.1 && s.t > 1.5 && s.phase === 'drive' && !s.parkReversing && s.coach !== 'hand')
    return key('hand', ['hand'], 'tt-park', 'Handbremse lösen', 'Release handbrake');
  if (s.gearDenied > 0 && s.manual) return key('clutch', ['clutch'], 'gear', 'Erst kuppeln', 'Clutch first');
  if (s.gearDenied > 0) return key('gearstop', [], 'gear', 'Nur im Stand', 'Only when stopped');
  if (s.manual && s.mg === 0 && s.v < 0.3 && s.t > 2)
    return key('first', ['clutch', 'gearUp'], 'gear', '1. Gang', '1st gear');
  if (s.neutralGas) return text('neutral', 'Gang N (Leerlauf)', 'Neutral selected');
  return null;
}

function helpPrompt(s) {
  if (!s.hints) return null;
  const side = SIDE[s.turn] || 0;
  if (side && s.turnNear && !s.inJunction && Math.sign(s.ind) !== side)
    return side < 0
      ? key('ind', ['indL'], 'ind-l', 'Links blinken', 'Signal left', { side })
      : key('ind', ['indR'], 'ind-r', 'Rechts blinken', 'Signal right', { side });
  if (s.lookTurn === 'left')
    return key('look', ['shL'], 'shoulder-l', 'Schulterblick links', 'Look left', { side: -1 });
  if (s.lookTurn === 'right')
    return key('look', ['shR'], 'shoulder-r', 'Schulterblick rechts', 'Look right', { side: 1 });
  const env = s.env || {};
  if ((env.dark || env.rain || env.fog) && !s.lights && s.t > 3)
    return key('lights', ['lights'], 'tt-lights', 'Licht an', 'Lights on');
  if (env.rain && !s.wiper && s.t > 5) return key('wiper', ['wiper'], 'tt-wiper', 'Wischer an', 'Wipers on');
  if (s.parkSet) return key('parkhand', ['hand'], 'tt-park', 'Handbremse anziehen', 'Set handbrake');
  return null;
}

export function promptFor(s) {
  if (s.demo) return text('demo', MODES.demo.name[0] + ' (Esc = Pause)', MODES.demo.name[1] + ' (Esc = pause)');
  if (s.paused) return null;
  if (s.speedWarning) return text('speed', 'Zu schnell – Tempo reduzieren', 'Over the limit – slow down');
  const control = controlPrompt(s);
  if (control) return control;
  if (!s.help) return null;
  const help = helpPrompt(s);
  if (help) return help;
  return s.textHint ? text('text', s.textHint.de, s.textHint.en) : null;
}

export function promptDone(prompt, s) {
  if (!prompt || !prompt.keys || !prompt.keys.length) return false;
  if (prompt.id === 'stall') return !s.stalled;
  if (prompt.id === 'hand') return !s.hand;
  if (prompt.id === 'first') return s.mg !== 0;
  if (prompt.id === 'ind') return Math.sign(s.ind) === prompt.side;
  if (prompt.id === 'look') return !s.lookTurn;
  if (prompt.id === 'lights') return !!s.lights;
  if (prompt.id === 'wiper') return !!s.wiper;
  if (prompt.id === 'parkhand') return !!s.hand;
  return false;
}
