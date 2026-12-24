import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dateIn, isSummer, photoDates } from '../../tools/photo_dates.js';

test('summer is from 1 June to 15 September, in both ways the states write a date', () => {
  for (const date of ['19-08-2025', '25.06.2024', '01.06.2024', '15.09.2024']) assert.ok(isSummer(date), date);
  for (const date of ['06.04.2024', '10.05.2025', '16.09.2024', '01-12-2025', '', undefined])
    assert.ok(!isSummer(date), date);
});

test('the date is read from its own field, not from another one', () => {
  const answer = "    flugjahr = '2025'\n    bildflug = '19-08-2025'\n    aenderung = '12-10-2026'\n";
  assert.equal(dateIn(answer, 'bildflug'), '19-08-2025');
  assert.equal(dateIn(answer, 'ua'), '');
});

test('a place counts only when all photographs around it are from summer, and dates are asked once', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dates-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'dates.json');
  const places = [];
  for (let x = 0; x <= 3000; x += 200) places.push([x, 100]);
  let asked = 0;
  const ask = async ({ x }) => {
    asked++;
    return x < 1500 ? '25.06.2024' : '06.04.2024';
  };
  const latlon = (x, z) => ({ x, z });
  const { summer, dates } = await photoDates({ file, places, latlon, ask });
  assert.deepEqual(dates, ['06.04.2024', '25.06.2024']);
  assert.ok(summer(200, 100) && summer(990, 130));
  assert.ok(!summer(1200, 100) && !summer(2600, 100));
  assert.ok(!summer(9000, 100), 'a place without a date');
  const before = asked;
  const again = await photoDates({ file, places, latlon, ask, offline: true });
  assert.equal(asked, before);
  assert.equal(again.summer(200, 100), true);
  await assert.rejects(photoDates({ file: file + 'x', places, latlon, ask, offline: true }), /Missing local dates/);
});
