import fs from 'node:fs';
import path from 'node:path';
import * as carriageway from '../../js/core/carriageway.js';
import * as events from '../../js/core/events.js';
import * as kerbs from '../../js/core/kerbs.js';
import * as map from '../../js/core/map.js';
import * as roundabouts from '../../js/core/roundabouts.js';
import * as state from '../../js/core/state.js';
import * as util from '../../js/core/util.js';
import * as controls from '../../js/input/controls.js';
import * as look from '../../js/input/look.js';
import * as autopilot from '../../js/sim/autopilot.js';
import * as basicTasks from '../../js/sim/basictasks.js';
import * as boxTask from '../../js/sim/box-task.js';
import * as drive from '../../js/sim/drive.js';
import * as examiner from '../../js/sim/examiner.js';
import * as jam from '../../js/sim/jam.js';
import * as cyclistRoom from '../../js/sim/cyclist-room.js';
import * as junctionScene from '../../js/sim/junction-scene.js';
import * as kerb from '../../js/sim/kerb.js';
import * as player from '../../js/sim/player.js';
import * as situations from '../../js/sim/situations.js';
import * as streetEvents from '../../js/sim/street-events.js';
import * as traffic from '../../js/sim/traffic.js';

const MODULES = [
  carriageway,
  events,
  kerbs,
  map,
  roundabouts,
  state,
  util,
  controls,
  look,
  autopilot,
  basicTasks,
  boxTask,
  drive,
  examiner,
  jam,
  junctionScene,
  cyclistRoom,
  kerb,
  player,
  situations,
  streetEvents,
  traffic,
];
const CODE = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'tools', 'testbot.js'), 'utf8');

export function gameBot() {
  const page = {
    window: {},
    hudUpdate() {},
    step: (dt) => drive.driveStep(dt, controls.readControls(), null),
  };
  const scope = Object.create(null);
  for (const module of MODULES.toReversed())
    for (const name of Object.keys(module))
      Object.defineProperty(scope, name, { get: () => module[name], configurable: true });
  Object.defineProperties(scope, Object.getOwnPropertyDescriptors(page));
  new Function('scope', `with (scope) { ${CODE} }`)(scope);
  return page.window.BOT;
}
