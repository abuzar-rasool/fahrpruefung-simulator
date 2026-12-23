import { LOOK_REASONS } from '../sim/junction-look.js';

const WHERE = {
  left: ['nach links', 'left'],
  right: ['nach rechts', 'right'],
  both: ['nach links und rechts', 'left and right'],
};

function mostCommon(list) {
  const times = new Map();
  for (const x of list) times.set(x, (times.get(x) || 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1])[0][0];
}

export function lookTip(passes) {
  const without = passes.filter((pass) => pass.missed.length);
  if (!without.length) return null;
  const sides = new Set(without.flatMap((pass) => pass.missed));
  const [de, en] = WHERE[sides.size > 1 ? 'both' : [...sides][0]];
  const [ruleDe, ruleEn] = LOOK_REASONS[mostCommon(without.map((pass) => pass.kind))];
  const n = without.length;
  const of = passes.length;
  return {
    sides: [...sides].sort(),
    title: ['Tipp: ' + de + ' schauen', 'Tip: look ' + en],
    text: [
      `An ${n} von ${of} ${of === 1 ? 'Kreuzung' : 'Kreuzungen'} haben wir deinen Blick in die Querstraße nicht gesehen. ` +
        `Schau ${de}, kurz bevor du weiterfährst. Regel dort: ${ruleDe}. Das zählt hier nicht als Fehler.`,
      `At ${n} of ${of} ${of === 1 ? 'junction' : 'junctions'} we did not see you look into the side street. ` +
        `Look ${en} just before you drive on. The rule there: ${ruleEn}. This does not count as a fault here.`,
    ],
  };
}
