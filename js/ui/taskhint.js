const step = (id, keys, icon, de, en) => ({ id, keys, icon, de, en });

export const TASK_STEPS = {
  faster: step('faster', ['gas'], 'speed', 'Schneller fahren', 'Drive faster'),
  priority: step('priority', ['gas'], 'priority', 'Sie haben Vorfahrt', 'You have priority'),
  lookLeft: step('lookLeft', ['shL'], 'shoulder-l', 'Links schauen', 'Look left'),
  lookRight: step('lookRight', ['shR'], 'shoulder-r', 'Rechts schauen', 'Look right'),
  lookBoth: step('lookBoth', ['shL', 'shR'], 'eye', 'Links, rechts schauen', 'Look both ways'),
  kerbRight: step('kerbRight', ['right'], 'kerb', 'Etwas nach rechts', 'A little right'),
  kerbLeft: step('kerbLeft', ['left'], 'kerb', 'Etwas nach links', 'A little left'),
  signalLeft: step('signalLeft', ['indL'], 'ind-l', 'Links blinken', 'Signal left'),
  signalRight: step('signalRight', ['indR'], 'ind-r', 'Rechts blinken', 'Signal right'),
  passStreet: step('passStreet', ['gas'], 'dir-straight', 'Rechts vorbeifahren', 'Drive past it'),
  passSpace: step('passSpace', ['gas'], 'dir-straight', 'Neben Auto fahren', 'Pull alongside car'),
  stop: step('stop', ['brake'], 'stop', 'Hier anhalten', 'Stop here'),
  letGo: step('letGo', ['brake'], 'stop', 'Hier loslassen', 'Let go here'),
  around: step('around', ['shL', 'shR'], 'eye', 'Rundum schauen', 'Look all round'),
  reverse: step('reverse', ['gear'], 'gear', 'Rückwärtsgang einlegen', 'Select reverse'),
  reverseManual: step('reverseManual', ['clutch', 'gearDn'], 'gear', 'Rückwärtsgang einlegen', 'Select reverse'),
  reverseAgain: step('reverseAgain', ['gear'], 'gear', 'Noch einmal drücken', 'Press once more'),
  brakeBack: step('brakeBack', ['brake'], 'gear', 'Halten: rückwärts', 'Hold to reverse'),
  gasForward: step('gasForward', ['gas'], 'gear', 'Wieder vorwärts', 'Forward again'),
  backByBrake: step('backByBrake', ['brake'], 'dir-uturn', 'Langsam rückwärts', 'Reverse slowly'),
  back: step('back', ['gas'], 'dir-uturn', 'Langsam rückwärts', 'Reverse slowly'),
  backRight: step('backRight', ['right'], 'dir-uturn', 'Voll rechts lenken', 'Full right lock'),
  backLeft: step('backLeft', ['left'], 'dir-uturn', 'Voll links lenken', 'Full left lock'),
  lookBack: step('lookBack', ['shR'], 'eye', 'Nach hinten schauen', 'Look behind you'),
  straighten: step('straighten', ['left', 'right'], 'dir-straight', 'Gerade ausrichten', 'Straighten up'),
  forward: step('forward', ['gear'], 'gear', 'Vorwärtsgang einlegen', 'Select forward gear'),
  forwardManual: step('forwardManual', ['clutch', 'gearUp'], 'gear', 'Vorwärtsgang einlegen', 'Select forward gear'),
  forwardNeutral: step('forwardNeutral', ['gearUp'], 'gear', 'Vorwärtsgang einlegen', 'Select forward gear'),
  passBay: step('passBay', ['gas'], 'dir-straight', 'An Lücke vorbei', 'Pass the bay'),
  steerIn: step('steerIn', ['right'], 'dir-park', 'Rechts einlenken', 'Steer in right'),
  deeper: step('deeper', ['gas'], 'dir-park', 'Weiter hinein', 'Further in'),
  deeperByBrake: step('deeperByBrake', ['brake'], 'dir-park', 'Weiter hinein', 'Further in'),
  driveOut: step('driveOut', ['gas'], 'dir-straight', 'Vorwärts herausfahren', 'Drive out forwards'),
};

const S = TASK_STEPS;
const BAY = { beside: 4, turnIn: -7, straight: 6, line: 0.05 };

export function ruleStep(text) {
  const gap = /mindestens ([\d,]+) m\b/.exec(text);
  if (gap) return step('gap', [], 'distance', gap[1] + ' m Abstand', 'Leave ' + gap[1].replace(',', '.') + ' m');
  if (/^Links und rechts schauen/.test(text)) return S.lookBoth;
  if (/^Links schauen/.test(text)) return S.lookLeft;
  if (/^Rechts schauen/.test(text)) return S.lookRight;
  return /^Sie haben Vorfahrt/.test(text) ? S.priority : null;
}

function beforeReverse(s) {
  if (s.v > 0.3) return S.stop;
  return selectReverse(s) || (s.around ? S.around : null);
}

export function selectReverse(s) {
  if (s.gear === 'R') return null;
  if (s.manual) return S.reverseManual;
  if (s.brakeBack) return S.brakeBack;
  return s.gear === 'N' ? S.reverseAgain : S.reverse;
}

const backwards = (s) => (s.backKey ? S.backByBrake : S.back);
function selectForward(s) {
  if (s.backKey) return S.gasForward;
  return s.manual ? S.forwardManual : S.forward;
}

const readyInBox = ({ backs, out, moved, entered, along }) =>
  out ? backs && !moved : backs && !entered && along >= BAY.beside;
const readyToReverse = (s) =>
  !s.reversing && s.v <= 0.3 && (s.type === 'box' ? readyInBox(s.box) : s.type === 'corner' ? s.passed : s.toCar <= 3);

export const onYourOwn = (s) => s.type === 'box' && !s.help;
export function gearStep(s) {
  return s.type && !onYourOwn(s) && readyToReverse(s) ? selectReverse(s) : null;
}

function cornerStep(s) {
  if (!s.passed) return S.passStreet;
  if (!s.reversing) return beforeReverse(s) || backwards(s);
  if (!s.revIn) return s.lookingBack ? null : S.lookBack;
  if (!s.turnRound) return s.v > 0.05 ? S.straighten : null;
  if (s.gear === 'R') return selectForward(s);
  return s.ind < 0 ? S.driveOut : S.signalLeft;
}

function parkStep(s) {
  if (s.reversing) return Math.abs(s.angle) > 0.6 ? S.backLeft : null;
  if (s.toCar > 0) return s.ind > 0 ? S.passSpace : S.signalRight;
  return beforeReverse(s) || S.backRight;
}

function boxOutStep(s) {
  const { backs, moved } = s.box;
  if (!moved && s.around) return S.around;
  if (backs) return selectReverse(s) || (moved ? null : backwards(s));
  if (s.gear === 'R' || s.gear === 'N') return selectForward(s);
  return moved ? null : S.driveOut;
}

function boxStep(s) {
  const { out, backs, along, entered, angle, road } = s.box;
  if (out) return boxOutStep(s);
  if (entered) {
    if (angle > BAY.straight * 3) return s.gear === 'R' ? S.backRight : S.steerIn;
    if (angle > BAY.straight) return S.straighten;
    if (s.backKey) return road > BAY.line ? S.deeperByBrake : S.letGo;
    return road > BAY.line ? S.deeper : S.stop;
  }
  if (s.ind <= 0) return S.signalRight;
  if (backs) return along < BAY.beside ? S.passBay : beforeReverse(s) || S.backRight;
  if (along < BAY.turnIn) return null;
  return s.around ? S.around : S.steerIn;
}

export function taskStep(s) {
  if (s.slow) return S.faster;
  if (s.rule) {
    const hint = ruleStep(s.rule);
    if (hint) return hint;
  }
  if (s.kerb) return s.kerb < 0 ? S.kerbRight : S.kerbLeft;
  if (s.type === 'corner') return cornerStep(s);
  if (s.type === 'box') return boxStep(s);
  return s.type === 'park' ? parkStep(s) : null;
}
