import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();

test(
  'the bot follows the homeward call on the exit ramp and returns to town without hard braking',
  { timeout: 180000 },
  async () => {
    const g = await game('?nointro&seed=1');
    await g.page.evaluate(readFileSync(new URL('../../tools/testbot.js', import.meta.url), 'utf8'));
    const result = await g.page.evaluate(() => {
      Math.random = mulberry32(7919);
      startDrive('exam');
      let callDistance = null;
      let peakDeceleration = 0;
      let reachedTown = false;
      BOT.run(() => {
        if (callDistance == null && P.e?.id === 'r2' && EX.ab.zone == null && EX.said?.until?.node === 'A2')
          callDistance = P.apDist;
        if (callDistance != null) {
          if (P.v > 0) peakDeceleration = Math.max(peakDeceleration, -P.acc);
          reachedTown = P.e?.id === 'n1' && P.dir === 1;
        }
        return reachedTown;
      }, 1400);
      return { callDistance, peakDeceleration, reachedTown };
    });
    assert.ok(result.callDistance >= 120, `call distance was ${result.callDistance} m`);
    assert.ok(result.reachedTown, 'the bot did not reach town from the exit ramp');
    assert.ok(result.peakDeceleration <= 4, `peak deceleration was ${result.peakDeceleration} m/s²`);
  },
);
