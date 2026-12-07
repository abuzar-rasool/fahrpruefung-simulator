import { TRAPS, armSide } from '../core/closures.js';
import { mulberry32 } from '../core/util.js';

export const TRAP_REASON = {
  anlieger: ['Richtig, dort ist nur für Anlieger frei.', 'Correct, only residents may drive in there.'],
  noentry: ['Richtig, dort ist die Einfahrt verboten.', 'Correct, no entry there.'],
  oneway: ['Richtig, das ist eine Einbahnstraße.', 'Correct, that is a one-way street.'],
  turnbanleft: ['Richtig, hier ist Linksabbiegen verboten.', 'Correct, no left turn here.'],
  turnbanright: ['Richtig, hier ist Rechtsabbiegen verboten.', 'Correct, no right turn here.'],
  works: ['Richtig, die Straße ist wegen einer Baustelle gesperrt.', 'Correct, the road is closed for road works.'],
};
export const TRAP_NEXT = {
  straight: ['Fahren Sie bitte geradeaus weiter.', 'Please go straight on.'],
  left: ['Biegen Sie bitte hier nach links ab.', 'Please turn left here.'],
  right: ['Biegen Sie bitte hier nach rechts ab.', 'Please turn right here.'],
  on: ['Gut, so fahren wir weiter.', 'Good, we carry on this way.'],
  new: ['Ich sage Ihnen den Weg neu an.', 'I will give you a new route.'],
};
export const TRAP_TURN_ROUND = [
  'Bitte wenden Sie, sobald es sicher möglich ist.',
  'Please turn round as soon as it is safe.',
];
export const TRAP_FAULT = {
  anlieger: [
    'Verbot für Kraftfahrzeuge (Zeichen 260, „Anlieger frei“) missachtet: in die Straße eingefahren (§ 41 Abs. 1 StVO). Verkehrszeichen gehen vor Anweisungen des Prüfers.',
    "Ignored sign 260 (no motor vehicles, residents only): drove into the street. Traffic signs come before the examiner's directions.",
  ],
  turnban: [
    'Vorgeschriebene Fahrtrichtung (Zeichen 209/214) missachtet: verbotswidrig abgebogen (§ 41 Abs. 1 StVO). Verkehrszeichen gehen vor Anweisungen des Prüfers.',
    "Ignored the compulsory direction sign (209/214): made a banned turn. Traffic signs come before the examiner's directions.",
  ],
  works: [
    'Verbot für Fahrzeuge aller Art (Zeichen 250) missachtet: in die gesperrte Straße eingefahren (§ 41 Abs. 1 StVO). Verkehrszeichen gehen vor Anweisungen des Prüfers.',
    "Ignored sign 250 (no vehicles): drove into the closed road. Traffic signs come before the examiner's directions.",
  ],
};
export const TRAP_STOP = [
  'Ohne Grund in der Kreuzung angehalten (§ 1 Abs. 2 StVO): Verkehrszeichen früh lesen und zügig weiterfahren',
  'Stopped in the junction for no reason: read the signs early and drive on smoothly',
];
export const TRAP_BRAKE = [
  'Unnötig stark gebremst, ohne dass jemand vorausfuhr (§ 4 Abs. 1 StVO): Verkehrszeichen früh lesen',
  'Braked hard with nothing ahead: read the signs early',
];

const reasonKey = (kind, side) => (kind === 'turnban' ? 'turnban' + side : kind);

export function trapPhrases() {
  const out = [TRAP_TURN_ROUND];
  for (const r of Object.values(TRAP_REASON))
    for (const x of Object.values(TRAP_NEXT)) out.push([r[0] + ' ' + x[0], r[1] + ' ' + x[1]]);
  return out;
}

export function trapConfirm(trap, next) {
  const r = TRAP_REASON[reasonKey(trap.kind, trap.side)];
  const x = TRAP_NEXT[next];
  return [r[0] + ' ' + x[0], r[1] + ' ' + x[1]];
}

export function trapCall(n, ai, side) {
  const typ = n.arms.length >= 4 ? 'Kreuzung' : 'Einmündung';
  if (side === 'straight')
    return ['Bitte fahren Sie an der nächsten ' + typ + ' geradeaus.', 'At the next junction, go straight on.', '↑'];
  const de = side === 'left' ? 'links' : 'rechts';
  const ic = side === 'left' ? '↰' : '↱';
  if (!n.arms.some((o) => o !== ai && -(ai.d.x * o.d.x + ai.d.z * o.d.z) > 0.8))
    return [
      'Bitte biegen Sie am Ende der Straße nach ' + de + ' ab.',
      'At the end of the road, turn ' + side + '.',
      ic,
    ];
  return [
    'Bitte biegen Sie an der nächsten ' + typ + ' nach ' + de + ' ab.',
    'At the next junction, turn ' + side + '.',
    ic,
  ];
}

export function trapOptions(n, inE, outId) {
  if ((n.type !== 'rvl' && n.type !== 'prio') || n.bend || n.arrows) return [];
  const ai = n.armOf[inE.id];
  if (!ai || !ai.canIn) return [];
  const conns = (n.connMap[inE.id] || []).filter((c) => !c.bike);
  const plan = conns.find((c) => c.out.id === outId);
  if (!plan || plan.closed) return [];
  const out = [];
  for (const a of n.arms) {
    if (a === ai || a.e.id === outId || a.e.kind === 'ramp') continue;
    const side = armSide(ai, a);
    if (!side) continue;
    const c = conns.find((q) => q.out === a.e);
    const wrongWay = !a.canOut && a.canIn && side !== 'straight';
    if (!wrongWay && !(c && c.closed)) continue;
    const turn = c ? c.turn : side;
    if (turn === plan.turn) continue;
    const kind = wrongWay ? (plan.turn === 'straight' ? 'noentry' : 'oneway') : c.closure.kind;
    out.push({ kind, edge: a.e.id, side: turn, planTurn: plan.turn, call: trapCall(n, ai, turn) });
  }
  return out;
}

let freeDrives = 0;
export function freeTrapDice(seed) {
  freeDrives++;
  const R = mulberry32((seed * 7919 + freeDrives * 104729 + 88) | 0);
  return { R, on: R() < TRAPS.chance };
}
