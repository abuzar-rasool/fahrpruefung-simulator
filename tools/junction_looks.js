import { MAP } from '../js/core/map.js';
import { CITIES } from '../js/data/cities.js';
import { mulberry32 } from '../js/core/util.js';
import { closeCity } from '../test/helpers/exam-drive.js';
import { useTown } from '../test/helpers/district.js';
import { useCity } from '../test/helpers/fingerprint.js';
import {
  HABIT_NAMES,
  INPUTS,
  carefulDriver,
  junctionSamples,
  mindsSigns,
  passJunction,
  passMockTest,
  straightAhead,
} from '../test/helpers/junction-look.js';

const [each = '3', seeds = '2', exams = '1'] = process.argv.slice(2).map(Number);
const inputs = Object.keys(INPUTS);
const tables = { careful: {}, careless: {}, exams: {} };

function count(table, keys, asked, hinted) {
  for (const key of ['all', ...keys]) {
    const row = (tables[table][key] ||= { junctions: 0, looksNeeded: 0, hints: 0 });
    row.junctions++;
    row.looksNeeded += asked ? 1 : 0;
    row.hints += hinted ? 1 : 0;
  }
}

function measureJunctions(city) {
  let k = 0;
  for (const { key, kind, conn } of junctionSamples(each))
    for (let seed = 1; seed <= seeds; seed++) {
      const dice = mulberry32(++k * 7919 + seed);
      const input = inputs[k % inputs.length];
      const habit = HABIT_NAMES[Math.floor(dice() * HABIT_NAMES.length)];
      const pace = 0.55 + dice() * 0.45;
      const drive = { input: INPUTS[input], seed, pace, roam: dice() < 0.5 };
      const signs = mindsSigns(() => carefulDriver(k, habit));
      for (const [table, eyes] of [
        ['careful', signs],
        ['careless', straightAhead],
      ]) {
        const run = passJunction(conn, { ...drive, eyes });
        const hinted = !!run.pass?.missed.length;
        if (!run.through) count(table, ['not through'], false, hinted);
        else count(table, [city, kind, input, habit], run.pass, hinted);
        if (hinted === (table === 'careful'))
          if (hinted || (run.through && run.pass))
            console.log(
              table,
              city,
              key,
              conn.node.id,
              conn.id,
              input,
              habit,
              seed,
              k,
              pace.toFixed(2),
              drive.roam,
              run,
            );
      }
    }
}

function measureMockTests({ id, mockTest }) {
  for (let seed = 1; mockTest && seed <= exams; seed++) {
    if (id === 'offenbach') useCity(seed, 'exam');
    else useTown(id, seed);
    const habit = HABIT_NAMES[seed % HABIT_NAMES.length];
    let k = seed * 1000;
    const { passes, seconds } = passMockTest(
      mindsSigns(() => carefulDriver(k++, habit)),
      INPUTS[inputs[seed % inputs.length]],
    );
    for (const pass of passes) {
      count('exams', [id, pass.kind, habit], true, pass.missed.length);
      if (pass.missed.length) console.log('exam', id, seed, habit, pass, MAP.nodes[pass.key.split('<')[0]].type);
    }
    console.log('exam', id, seed, Math.round(seconds), 's', passes.length, 'junctions');
  }
}

for (const city of CITIES) {
  if (each) {
    useTown(city.id, 1);
    measureJunctions(city.id);
  }
  measureMockTests(city);
}
closeCity();
for (const [name, table] of Object.entries(tables)) {
  console.log(name);
  console.table(table);
}
