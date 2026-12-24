import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { useTown } from '../helpers/district.js';

const STEP = 0.5;
const NEAR = 10;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

function linesOf(e) {
  return [0, 1].flatMap((idx) => {
    const arm = (idx === 0 ? e.nb : e.na).arms.find((a) => a.e === e && a.inIdx === idx);
    const lanes = e.lanes?.[idx] || [e.lane[idx]];
    const changes = arm ? [...(arm.leads || []), arm.appr] : [];
    return [...lanes, ...changes].filter(Boolean).map((line) => ({ e, idx, line }));
  });
}

function streetBeside({ e, idx, line }, s) {
  const along = (idx === 0 ? s : line.len - s) * (e.core.len / line.len);
  const near = e.core.slice(along - NEAR, along + NEAR);
  const { x, z } = line.at(s);
  return near.at(near.project(x, z).s);
}

function turnsBack(lane) {
  for (let s = 0; s < lane.line.len; s += STEP) {
    const p = lane.line.at(s);
    const street = streetBeside(lane, s);
    if ((p.dx * street.dx + p.dz * street.dz) * (lane.idx === 0 ? 1 : -1) < 0) return true;
  }
  return false;
}

test('in every city no lane, and no line from one lane to another, points against its own direction', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const lines = MAP.edgeList.flatMap(linesOf);
    assert.ok(lines.length > MAP.edgeList.length, id);
    assert.deepEqual(
      lines.filter(turnsBack).map(({ e, idx }) => `${e.id} direction ${idx}`),
      [],
      id,
    );
  }
});
