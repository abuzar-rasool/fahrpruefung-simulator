'use strict';
// Loads the game's plain browser scripts into an isolated Node VM, the same way the page loads them
// (shared global scope, no modules). Each call gives a fresh world, so tests never leak state.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', '..');
// Layer folders of the game scripts (js/<layer>/<name>.js), so tests can name files without the folder
const LAYER = { util: 'core', map: 'core', traffic: 'sim', examiner: 'sim', player: 'sim', autopilot: 'sim', headtrack: 'input' };
const SIM_FILES = ['util', 'map', 'traffic', 'examiner'];

function loadScripts(files = SIM_FILES, globals = {}) {
  const ctx = {
    console, Math, JSON,
    performance: { now: () => 0 },
    navigator: {},
    document: { getElementById: () => null },
    window: {},
    location: { search: '' },
    localStorage: { getItem: () => null, setItem() {} },
    ...globals,
  };
  vm.createContext(ctx);
  for (const f of files) {
    const file = path.join(ROOT, 'js', LAYER[f] ? LAYER[f] + '/' + f : f) + '.js';
    // file:// name: stack traces point at the real file, and coverage tools (c8) can map it
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: pathToFileURL(file).href });
  }
  // Top-level const/let of the scripts are not properties of ctx: read them through run()
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, run };
}

// A built town for a seed, with seeded randomness for traffic and examiner
function town(seed) {
  const sim = loadScripts(SIM_FILES, { FAHR_SEED: seed });
  sim.run(`RNG = mulberry32(${seed} * 7919); buildMap();`);
  return sim;
}

module.exports = { ROOT, loadScripts, town };
