const RULE = /^(no|only)_(left_turn|right_turn|straight_on)$/;
const DAY_OR_HOUR = ['day_on', 'day_off', 'hour_on', 'hour_off', 'restriction:conditional'];

export const restrictionQuery = ({ s, w, n, e }) =>
  `[out:json][timeout:60][bbox:${[s, w, n, e].map((v) => v.toFixed(5)).join(',')}];rel["type"="restriction"];out body;`;

export function turnRules(elements) {
  const rules = [];
  for (const el of elements) {
    const t = el.tags;
    if (el.type !== 'relation' || t?.type !== 'restriction') continue;
    const [, kind] = RULE.exec(t.restriction || '') || [];
    if (!kind || DAY_OR_HOUR.some((k) => t[k])) continue;
    if (/\b(motorcar|motor_vehicle)\b/.test(t.except || '')) continue;
    const role = (r) => el.members.filter((m) => m.role === r);
    const [from, to, via] = [role('from'), role('to'), role('via')];
    if (from.length !== 1 || to.length !== 1 || via.length !== 1 || via[0].type !== 'node') continue;
    if (from[0].type !== 'way' || to[0].type !== 'way') continue;
    rules.push({ id: el.id, kind, from: from[0].ref, to: to[0].ref, via: 'o' + via[0].ref });
  }
  return rules;
}

function legalSteps(g, members, rules) {
  const at = new Map();
  for (const r of rules) (at.get(r.via) || at.set(r.via, []).get(r.via)).push(r);
  const allowed = (node, from, to) =>
    (at.get(node) || []).every((r) => r.from !== from || (r.kind === 'no' ? r.to !== to : r.to === to));
  return {
    allowed,
    next: (node) =>
      (g.nodes.get(node)?.segs || []).flatMap((s) => {
        const forward = s.a.id === node;
        const to = forward ? s.b.id : s.a.id;
        const open = !s.attr.ow || s.attr.ow > 0 === forward;
        return open && members.has(to) ? [{ to, way: s.way }] : [];
      }),
  };
}

function crossing({ allowed, next }, starts, exits) {
  const leaves = (here) =>
    exits.some((end) => end.at === here.at && end.next !== here.before && allowed(here.at, here.way, end.way));
  const walk = (here, seen) =>
    leaves(here) ||
    next(here.at).some(
      ({ to, way }) =>
        to !== here.before &&
        !seen.has(to) &&
        allowed(here.at, here.way, way) &&
        walk({ at: to, way, before: here.at }, new Set(seen).add(to)),
    );
  return starts.some(({ at, way, next: before }) => walk({ at, way, before }, new Set([at])));
}

export function turnBans(net, rules, g) {
  const nodeOf = new Map();
  for (const n of net.nodes.values()) for (const id of n.was || [n.id]) nodeOf.set(id, n);
  const at = new Map();
  for (const rule of rules) {
    const n = nodeOf.get(rule.via);
    if (n) (at.get(n) || at.set(n, []).get(n)).push(rule);
  }
  const inc = net.incidence();
  const stats = { rules: rules.length, placed: 0, sealed: 0 };
  const bans = [];
  for (const [n, own] of at) {
    const arms = inc.get(n.id).filter((e) => e.a !== e.b && e.endsA);
    if (arms.length < 3) continue;
    stats.placed += own.length;
    const members = new Set(n.was || [n.id]);
    const ends = (e) => (e.a === n.id ? e.endsA : e.endsB);
    const leaves = (e) => !e.ow || e.ow > 0 === (e.a === n.id);
    const arrives = (e) => !e.ow || e.ow > 0 === (e.b === n.id);
    const [free, ruled] = [[], own].map((list) => legalSteps(g, members, list));
    for (const from of arms.filter(arrives)) {
      const exits = arms.filter((e) => e !== from && leaves(e));
      const shut = exits.filter((e) => crossing(free, ends(from), ends(e)) && !crossing(ruled, ends(from), ends(e)));
      if (shut.length === exits.length) stats.sealed += shut.length ? 1 : 0;
      else for (const to of shut) bans.push({ node: n.id, from, to });
    }
  }
  return { bans, stats };
}
