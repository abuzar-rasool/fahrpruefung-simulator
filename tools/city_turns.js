const RULE = /^(no|only)_(left_turn|right_turn|straight_on)$/;
const DAY_OR_HOUR = ['day_on', 'day_off', 'hour_on', 'hour_off'];
const RESIDENTS = /^none @ \(?destination\)?$/;

export const restrictionQuery = ({ s, w, n, e }) =>
  `[out:json][timeout:60][bbox:${[s, w, n, e].map((v) => v.toFixed(5)).join(',')}];rel["type"="restriction"];out body;`;

export function turnRules(elements) {
  const rules = [];
  for (const el of elements) {
    const t = el.tags;
    if (el.type !== 'relation' || t?.type !== 'restriction') continue;
    const [, kind] = RULE.exec(t.restriction || '') || [];
    const conditional = t['restriction:conditional'];
    if (!kind || DAY_OR_HOUR.some((k) => t[k]) || (conditional && !RESIDENTS.test(conditional))) continue;
    if (/\b(motorcar|motor_vehicle)\b/.test(t.except || '')) continue;
    const role = (r) => el.members.filter((m) => m.role === r);
    const [from, to, via] = [role('from'), role('to'), role('via')];
    if (from.length !== 1 || to.length !== 1 || via.length !== 1) continue;
    if (from[0].type !== 'way' || to[0].type !== 'way') continue;
    const place = via[0].type === 'node' ? { via: 'o' + via[0].ref } : { over: via[0].ref };
    rules.push({ id: el.id, kind, from: from[0].ref, to: to[0].ref, ...place });
  }
  return rules;
}

function legalSteps(g, members, rules) {
  const at = new Map();
  for (const r of rules) {
    const place = r.via ?? r.over;
    (at.get(place) || at.set(place, []).get(place)).push(r);
  }
  const obeys = (place, from, to) =>
    (at.get(place) || []).every((r) => r.from !== from || (r.kind === 'no' ? r.to !== to : r.to === to));
  const allowed = (here, to) => obeys(here.at, here.way, to) && (to === here.way || obeys(here.way, here.origin, to));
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
    exits.some((end) => end.at === here.at && end.next !== here.before && allowed(here, end.way));
  const walk = (here, seen) =>
    leaves(here) ||
    next(here.at).some(
      ({ to, way }) =>
        to !== here.before &&
        !seen.has(to) &&
        allowed(here, way) &&
        walk(
          { at: to, way, origin: way === here.way ? here.origin : here.way, before: here.at },
          new Set(seen).add(to),
        ),
    );
  return starts.some(({ at, way, next: before }) => walk({ at, way, before }, new Set([at])));
}

function openEnds(g, ends, arriving) {
  const open = ends.filter(({ at, way, next }) => {
    const seg = g.nodes.get(at)?.segs.find((s) => s.way === way && [s.a.id, s.b.id].includes(next));
    return !seg?.attr.ow || seg.attr.ow > 0 === ((arriving ? seg.b.id : seg.a.id) === at);
  });
  return open.length ? open : ends;
}

export function turnBans(net, rules, g) {
  const nodeOf = new Map();
  for (const n of net.nodes.values()) for (const id of n.was || [n.id]) nodeOf.set(id, n);
  const at = new Map();
  const inside = new Map();
  for (const [id, n] of nodeOf)
    for (const s of g.nodes.get(id)?.segs || [])
      if (nodeOf.get(s.a.id) === n && nodeOf.get(s.b.id) === n) inside.set(s.way, n);
  for (const rule of rules) {
    const n = rule.via ? nodeOf.get(rule.via) : inside.get(rule.over);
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
    const leaving = (e) => openEnds(g, ends(e), false);
    const leaves = (e) => !e.ow || e.ow > 0 === (e.a === n.id);
    const arrives = (e) => !e.ow || e.ow > 0 === (e.b === n.id);
    const [free, ruled] = [[], own].map((list) => legalSteps(g, members, list));
    for (const from of arms.filter(arrives)) {
      const exits = arms.filter((e) => e !== from && leaves(e));
      const starts = openEnds(g, ends(from), true);
      const shut = exits.filter((e) => crossing(free, starts, leaving(e)) && !crossing(ruled, starts, leaving(e)));
      if (shut.length === exits.length) stats.sealed += shut.length ? 1 : 0;
      else for (const to of shut) bans.push({ node: n.id, from, to });
    }
  }
  return { bans, stats };
}
