import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useFitTable } from '../../js/core/kerbs.js';
import { MAP } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { DT, useTown } from '../helpers/district.js';

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');
const START_FILES = ['index.json', 'cover.bin', 'facts.json', 'fits.json', 'graph.json'];
const SEED = 74;
const STEPS = 1200;
const LIMITS = {
  offenbach: { mode: 'exam', download: 1_400_000, load: 9_700_000, mean: 120, worst: 1_100 },
  frankfurt: { mode: 'free', download: 330_000, load: 1_900_000, mean: 80, worst: 6_000 },
};
const MEANS = {
  download: 'bytes of town files before the first drive',
  load: 'distance checks to build the town and start a drive',
  mean: 'distance checks in an average driving step',
  worst: 'distance checks in the heaviest driving step',
};

function counted(work) {
  const own = Poly.prototype.project;
  let checks = 0;
  Poly.prototype.project = function (x, z) {
    checks += this.p.length - 1;
    return own.call(this, x, z);
  };
  const since = () => {
    const done = checks;
    checks = 0;
    return done;
  };
  try {
    return work(since);
  } finally {
    Poly.prototype.project = own;
  }
}

function measure(id, mode) {
  const files = path.join(TOWNS, id, 'v1');
  const download = START_FILES.reduce((sum, name) => sum + fs.statSync(path.join(files, name)).size, 0);
  useFitTable(JSON.parse(fs.readFileSync(path.join(files, 'fits.json'), 'utf8')));
  try {
    useTown(id, SEED);
    return counted((since) => {
      MAP.built = false;
      startSimDrive(mode);
      const load = since();
      startSimDrive('demo');
      since();
      const steps = Array.from({ length: STEPS }, () => {
        driveStep(DT, {}, null);
        return since();
      });
      return {
        download,
        load,
        mean: Math.round(steps.reduce((sum, n) => sum + n, 0) / STEPS),
        worst: Math.max(...steps),
      };
    });
  } finally {
    useFitTable(null);
  }
}

for (const [id, { mode, ...limits }] of Object.entries(LIMITS))
  test(`${id} loads and drives within its limits of work`, () => {
    const found = measure(id, mode);
    const over = Object.keys(limits)
      .filter((key) => found[key] > limits[key])
      .map((key) => `${MEANS[key]}: ${found[key]}, limit ${limits[key]}`);
    assert.deepEqual(
      over,
      [],
      `${id} got more expensive. Make it cheaper, or raise the limit and say why in the commit.`,
    );
  });
