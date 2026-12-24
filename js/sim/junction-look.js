import { onRing } from '../core/roundabouts.js';
import { MAP, fastMerge, yieldsTo } from '../core/map.js';
import { addAll } from '../core/util.js';
import { EX, ruleHint } from './examiner.js';
import { P } from './player.js';

export const JUNCTION_LOOK = {
  seconds: 15,
  metres: 35,
  over: 1,
  moving: 0.3,
  hintGap: 30,
  besideCos: 0.64,
  yaw: { left: 0.55, right: -0.9 },
};
const HINTS = {
  left: ['Links schauen', 'Look left'],
  right: ['Rechts schauen', 'Look right'],
  both: ['Links und rechts schauen', 'Look left and right'],
};
export const LOOK_REASONS = {
  right: ['rechts vor links (§ 8 Abs. 1 StVO)', 'traffic from the right goes first'],
  giveWay: ['Vorfahrt gewähren (§ 8 Abs. 2 StVO)', 'you must give way'],
  stop: ['Halt, Vorfahrt gewähren (§ 8 Abs. 2 StVO)', 'you must stop and give way'],
  ring: ['Vorfahrt im Kreisverkehr (§ 8 Abs. 1a StVO)', 'traffic on the roundabout goes first'],
  bend: ['abknickende Vorfahrt (§ 9 Abs. 3 StVO)', 'you leave the bending priority road'],
  leave: ['Einfahren auf die Straße (§ 10 StVO)', 'everyone on the street goes first'],
};
const SIDE_OF = { shL: 'left', mirrorL: 'left', shR: 'right', mirrorR: 'right' };
const LOOKS = { seen: {}, pass: null, passes: [], hintT: -Infinity };

export function junctionLookInit() {
  Object.assign(LOOKS, { seen: {}, pass: null, passes: [], hintT: -Infinity });
}

const besideStreet = (e) => !!(e.vb || e.lot || e.private);
const hasPriority = (n, e) => n.type === 'prio' && n.prio.includes(e.id);
const comesOut = (c) => !!(c.in.vb || c.in.lot) && !hasPriority(c.node, c.in);
const isRing = (n) => n.type === 'roundabout' || n.prio?.some((id) => onRing(MAP.edges[id]));

function goesFirst(o, c) {
  const n = c.node;
  if (o.in === c.in || o.closed || !n.cr[o.id + '|' + c.id]) return false;
  if (n.type === 'roundabout') return true;
  if (comesOut(c) && !besideStreet(o.in)) return true;
  if (besideStreet(o.in) && !besideStreet(c.in)) return false;
  return yieldsTo(c, o);
}

function sideOf(o, c) {
  if (c.node.type === 'roundabout') return 'left';
  const ahead = { x: -c.ai.d.x, z: -c.ai.d.z };
  const from = o.ai.d;
  if (Math.abs(ahead.x * from.x + ahead.z * from.z) > JUNCTION_LOOK.besideCos) return null;
  return ahead.x * from.z - ahead.z * from.x > 0 ? 'right' : 'left';
}

export function lookKind(c) {
  const n = c.node;
  if (n.type === 'light' || n.type === 'pass' || fastMerge(n, c.in)) return null;
  if (comesOut(c) && n.arms.some((arm) => !besideStreet(arm.e))) return 'leave';
  if (n.type === 'rvl') return 'right';
  if (n.stop.includes(c.in.id)) return 'stop';
  if (n.prio.includes(c.in.id)) return 'bend';
  return isRing(n) ? 'ring' : 'giveWay';
}

export function lookSides(c) {
  const from = {};
  if (!lookKind(c)) return from;
  for (const o of c.node.conns) {
    if (!goesFirst(o, c)) continue;
    const side = sideOf(o, c);
    if (side) from[side] = Math.min(from[side] ?? Infinity, c.node.cr[o.id + '|' + c.id][0]);
  }
  return from;
}

function noteLook() {
  const { left, right } = JUNCTION_LOOK.yaw;
  const side = SIDE_OF[P.lookAt] || (P.lookYaw > left ? 'left' : P.lookYaw < right ? 'right' : null);
  if (side) LOOKS.seen[side] = { t: EX.t, dist: EX.dist };
}

export function lookSeen(side) {
  const at = LOOKS.seen[side];
  return !!at && EX.t - at.t <= JUNCTION_LOOK.seconds && EX.dist - at.dist <= JUNCTION_LOOK.metres;
}

function hint(kind, sides) {
  if (EX.mode === 'exam' || EX.t - LOOKS.hintT < JUNCTION_LOOK.hintGap) return;
  LOOKS.hintT = EX.t;
  const [de, en] = HINTS[sides.length > 1 ? 'both' : sides[0]];
  ruleHint(de + ': ' + LOOK_REASONS[kind][0], en + ': ' + LOOK_REASONS[kind][1]);
}

function passOf(c) {
  const key = c.node.id + '<' + c.in.id;
  if (LOOKS.pass?.key !== key) LOOKS.pass = { key, kind: lookKind(c), judged: [], missed: [] };
  return LOOKS.pass;
}

export function junctionLookStep() {
  noteLook();
  if (!EX.started || EX.quiet || EX.task || EX.phase !== 'drive' || EX.ab.zone != null) return;
  const c = P.jx ? P.conn : P.apConn;
  if (!c || P.sv < JUNCTION_LOOK.moving) return;
  const depth = P.jx ? P.s + P.len / 2 : -P.apDist;
  if (depth < JUNCTION_LOOK.over) return;
  const pass = passOf(c);
  const from = lookSides(c);
  const open = Object.keys(from).filter((side) => !pass.judged.includes(side));
  const due = open.filter((side) => depth >= from[side]);
  if (!due.length) return;
  if (!pass.judged.length) LOOKS.passes.push(pass);
  addAll(pass.judged, due);
  const missed = due.filter((side) => !lookSeen(side));
  if (!missed.length) return;
  addAll(pass.missed, missed);
  hint(
    pass.kind,
    open.filter((side) => !lookSeen(side)),
  );
}

export const junctionLooks = () => LOOKS.passes;
