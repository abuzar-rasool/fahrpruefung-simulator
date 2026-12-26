import { gridAdd, gridNear, makeGrid } from '../core/grid.js';
import { addAll } from '../core/util.js';

export const POST = {
  apart: 1,
  maxSigns: 3,
  top: 4.3,
  tight: 5.2,
  gap: 0.03,
  level: 0.3,
  behind: 0.05,
  opposite: -0.9,
  steps: [1.5, 3, 4.5, 6, 8, 10, 12, 15],
};
const ALONE = /^(exit|ab|bake|dir|andreas|signal)/;
const TOWN = /^ort/;
const SOLO = /^(kinder|wild|bumps|slip|danger|peds|bikewarn|narrowR|works|signals|railwarn|zebra)$/;
const NAME = /^sn:/;
const PLATE = /^zz/;
const AUX = /^(zz|sn:|hs:)/;
const SIDE = /^(zz|sn:|hs:|ow_)/;
const WAIT = /^(stop|yield)$/;
const PRIO = /^(prio|vorfahrt)$/;
const STILL = /^(nostop|nopark|park|halt)$/;
const FIRST = /^(stop|yield|prio|vorfahrt)/;

const rank = (signs) => (signs.some((s) => FIRST.test(s.type)) ? 0 : NAME.test(signs[0].type) ? 2 : 1);
const facing = (a, b) => Math.cos(a.h - b.h);
const overlap = (a, b) => a.height - a.hh < b.height + b.hh && b.height - b.hh < a.height + a.hh;
const hides = (a, b) => facing(a, b) > POST.opposite && overlap(a, b);

function stacked(groups) {
  const order = groups
    .flatMap((signs) => [
      signs.filter((s) => !NAME.test(s.type)),
      ...signs.filter((s) => NAME.test(s.type)).map((s) => [s]),
    ])
    .filter((signs) => signs.length)
    .sort((a, b) => rank(a) - rank(b));
  const done = [];
  for (const group of order) {
    let lift = 0;
    for (let again = true; again;) {
      again = false;
      for (const sign of group)
        for (const other of done) {
          const raised = { ...sign, height: sign.height + lift };
          if (!hides(raised, other)) continue;
          lift = other.height + other.hh + POST.gap + sign.hh - sign.height;
          again = true;
        }
    }
    for (const sign of group) done.push({ ...sign, height: sign.height + lift, sign });
  }
  return done;
}

const postTop = (signs) => Math.max(...signs.map((s) => s.height + s.hh));
const sameSign = (a, b) => a.type === b.type && facing(a, b) > -POST.opposite;

export const canShare = (a, b) => {
  if (ALONE.test(a.type) || ALONE.test(b.type)) return false;
  const c = facing(a, b);
  if (c <= POST.opposite) return true;
  if (TOWN.test(a.type) || TOWN.test(b.type)) return false;
  if (!SIDE.test(a.type) && !SIDE.test(b.type) && c < 0.85) return false;
  if ((WAIT.test(a.type) && PRIO.test(b.type)) || (PRIO.test(a.type) && WAIT.test(b.type))) return false;
  return AUX.test(a.type) || AUX.test(b.type) || (!SOLO.test(a.type) && !SOLO.test(b.type)) || sameSign(a, b);
};

export function joinPost(existing, added, limit = POST.top) {
  const known = existing.flat();
  const extra = added.filter((sign) => !known.some((other) => sameSign(sign, other)));
  const fresh = extra.length && added.some((sign) => PLATE.test(sign.type)) ? added : extra;
  if (fresh.some((a) => known.some((b) => !canShare(a, b)))) return null;
  const main = [...known, ...fresh].filter((s) => !AUX.test(s.type));
  for (const a of main) {
    const same = main.filter((b) => facing(a, b) > 0.5);
    if (same.length > POST.maxSigns) return null;
    if (same.length === POST.maxSigns && same.filter((b) => !STILL.test(b.type)).length > 1) return null;
  }
  const groups = fresh.length ? [...existing, fresh] : existing;
  const signs = stacked(groups);
  return postTop(signs) > limit ? null : { fresh, groups, signs };
}

function share(post, more, dropped, limit) {
  const joined = joinPost(post.groups, more.signs, limit);
  if (!joined) return false;
  const { fresh, groups, signs } = joined;
  for (const sign of more.signs) if (!fresh.includes(sign)) dropped.add(sign);
  const { pole } = post;
  for (const { sign, height } of signs) {
    sign.height = height;
    sign.x = pole.x - Math.cos(sign.h) * POST.behind;
    sign.z = pole.z - Math.sin(sign.h) * POST.behind;
  }
  for (const sign of fresh) sign.pole = false;
  post.groups = groups;
  pole.h = Math.max(pole.h, ...signs.map((s) => s.height));
  addAll((pole.shared ??= []), [more.pole, ...(more.pole.shared || [])]);
  dropped.add(more.pole);
  return true;
}

function moveAway(post, free) {
  const [{ h }] = post.signs;
  for (const step of POST.steps)
    for (const way of [step, -step]) {
      const dx = Math.cos(h) * way;
      const dz = Math.sin(h) * way;
      if (!free({ x: post.pole.x + dx, z: post.pole.z + dz, y: post.pole.y })) continue;
      for (const thing of [post.pole, ...post.signs]) {
        thing.x += dx;
        thing.z += dz;
      }
      return true;
    }
  return false;
}

export function sharePosts(posts, clear) {
  const grid = makeGrid(4);
  const near = [];
  const dropped = new Set();
  const closeTo = (at) =>
    [...gridNear(grid, at.x, at.z, POST.apart, near)]
      .map((i) => ({ post: grid.items[i], gap: Math.hypot(grid.items[i].pole.x - at.x, grid.items[i].pole.z - at.z) }))
      .filter(({ post, gap }) => gap < POST.apart && Math.abs((post.pole.y || 0) - (at.y || 0)) < POST.level)
      .sort((a, b) => a.gap - b.gap)
      .map(({ post }) => post);
  for (const post of [...posts].sort((a, b) => rank(a.signs) - rank(b.signs))) {
    const others = closeTo(post.pole);
    const sharesUpTo = (limit) => others.some((other) => share(other, post, dropped, limit));
    if (sharesUpTo(POST.top)) continue;
    const moved = others.length && moveAway(post, (at) => clear(at) && !closeTo(at).length);
    if (!moved && sharesUpTo(POST.tight)) continue;
    post.groups = [post.signs];
    gridAdd(grid, post, post.pole.x, post.pole.z);
  }
  return dropped;
}
