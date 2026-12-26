import { MAP, START, limitNow } from '../../js/core/map.js';
import { ringPart, signalSide } from '../../js/core/roundabouts.js';
import { SIM } from '../../js/core/state.js';
import { ms } from '../../js/core/util.js';
import { EX, connFor, exStep, forkSide } from '../../js/sim/examiner.js';
import { spokenSeconds } from '../../js/sim/lane-call.js';
import { P } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { DT, moveTo, putCar } from './district.js';

const LEARNER = { pace: 0.93, brake: 2, gain: 1.5, signal: 4, walk: 7 };

function stretches(first, steps) {
  const all = [];
  let now = null;
  let e = first;
  for (const [k, st] of steps.entries()) {
    const n = MAP.nodes[st.node];
    const c = e && !st.ab && !st.back && !st.uturn && connFor(n, e, st.out, steps[k + 1]?.out);
    if (c && !c.closed) (now ||= { ways: [] }).ways.push(c);
    else {
      if (now) all.push(now);
      now = null;
    }
    e = MAP.edges[st.out];
  }
  if (now) all.push(now);
  return all;
}

const usual = (e) => ms(e.vb ? LEARNER.walk : limitNow(e, SIM.env)) * LEARNER.pace;

function roadOf(ways) {
  const parts = [];
  let from = 0;
  const add = (line, v, more) => {
    parts.push({ line, from, v, ...more });
    from += line.len;
  };
  for (const c of ways) {
    add(c.appr || c.lead || c.in.lane[c.inIdx], usual(c.in), { to: c });
    add(c.poly, Math.min(usual(c.in), usual(c.out), c.vmax), { conn: c });
  }
  const { out, outIdx } = ways.at(-1);
  add(out.lane[outIdx], usual(out), {});
  return { parts, metres: from };
}

function paceOf({ parts, metres }) {
  const v = Array.from({ length: Math.ceil(metres) + 1 });
  let k = 0;
  for (let s = 0; s < v.length; s++) {
    while (parts[k + 1] && parts[k + 1].from <= s) k++;
    v[s] = parts[k].v;
  }
  for (let s = v.length - 2; s >= 0; s--) v[s] = Math.min(v[s], Math.sqrt(v[s + 1] ** 2 + 2 * LEARNER.brake));
  for (let s = 1; s < v.length; s++) v[s] = Math.min(v[s], Math.sqrt(v[s - 1] ** 2 + 2 * LEARNER.gain));
  return (s) => v[Math.min(v.length - 1, Math.floor(s))];
}

const kindOf = (c) =>
  ringPart(c) || c.node.type === 'roundabout' ? 'ring' : forkSide(c.node, c.in, c) ? 'fork' : c.turn;

function signalAtOnce(ways) {
  const { said } = EX;
  const turn = ways.findIndex((c) => signalSide(c) || c.node.type === 'roundabout' || ringPart(c));
  const c = ways[turn];
  const step = EX.plan[turn];
  if (!c || ringPart(c) || step?.node !== c.node.id || step.calledAt == null) return 0;
  const heard = EX.t - step.calledAt > spokenSeconds([said.de, said.en]);
  const straightFirst = turn > 0 && said.t === step.calledAt && / geradeaus\. Danach /.test(said.de);
  return heard && !straightFirst ? signalSide(c) : 0;
}

function listenOn({ ways }, atOnce) {
  const road = roadOf(ways);
  const pace = paceOf(road);
  const { parts } = road;
  const start = P.len / 2 + 6;
  putCar(ways[0].in, ways[0].inIdx, Math.max(0, parts[0].line.len - start - P.len / 2), pace(start), 'exam');
  const steps = (from) => ways.slice(from).map((c) => ({ node: c.node.id, out: c.out.id }));
  EX.plan = steps(0);
  const heard = [];
  const turns = [];
  let k = 0;
  let t = 0;
  let inside = null;
  let lostAt = -Infinity;
  for (let s = start; s < road.metres - 8; t += DT) {
    while (parts[k + 1] && parts[k + 1].from <= s) k++;
    const v = pace(s);
    moveTo(parts[k].line, s - parts[k].from, v);
    const next = parts[k].to;
    const step = EX.plan[0];
    const told = step?.calledAt != null || step?.laneAt != null;
    const near = next && parts[k + 1].from - s < v * LEARNER.signal + P.len / 2;
    const turning = parts[k].conn || (near && told ? next : null);
    const early = atOnce ? signalAtOnce(ways.slice(Math.floor(k / 2))) : 0;
    P.ind = signalSide(turning) || EX.laneWish?.side || early;
    Object.assign(TR, { veh: [], peds: [] });
    updatePlayerNav(P);
    if (P.jx && P.jx.node !== inside) {
      inside = P.jx.node;
      const c = ways.find((q) => q.node === inside && q.in === P.jx.inEdge);
      if (c && c.node.type !== 'pass' && step?.node === c.node.id)
        turns.push({
          c,
          calledAt: step.calledAt,
          t: EX.t,
          s,
          kind: kindOf(c),
          lost: step.calledAt - lostAt < 1,
        });
    }
    if (!P.jx) inside = null;
    exStep(DT);
    if (EX.plan[0]?.laneFixed) lostAt = t;
    if (EX.said && EX.said !== heard.at(-1)?.said) heard.push({ said: EX.said, t: EX.t, s, lost: t - lostAt < 1 });
    const w = Math.floor(k / 2);
    const planned = EX.plan[0];
    const onPlan = ways
      .slice(Math.max(0, w - 1), w + 2)
      .some((c) => c.node.id === planned?.node && c.out.id === planned.out);
    if (next && !P.jx && !onPlan) {
      EX.plan = steps(w);
      EX.plan[0].laneFixed = true;
      EX.said = null;
    }
    s += v * DT;
  }
  for (const turn of turns) turn.call = heard.find(({ t: at }) => at === turn.calledAt);
  return { heard, turns, start, faults: EX.faults.filter((f) => f.sev > 0) };
}

export const listenToRoute = ({ signalsAtOnce = false } = {}) =>
  stretches(MAP.edges[START.edge], MAP.route).map((way) => listenOn(way, signalsAtOnce));
