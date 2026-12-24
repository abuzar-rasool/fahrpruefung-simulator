import * as core_bays from '../core/bays.js';
import * as core_carriageway from '../core/carriageway.js';
import * as core_events from '../core/events.js';
import * as core_kerbs from '../core/kerbs.js';
import * as core_map from '../core/map.js';
import * as core_roundabouts from '../core/roundabouts.js';
import * as core_state from '../core/state.js';
import * as core_util from '../core/util.js';
import * as sim_accident from '../sim/accident.js';
import * as sim_autopilot from '../sim/autopilot.js';
import * as sim_basictasks from '../sim/basictasks.js';
import * as sim_box_task from '../sim/box-task.js';
import * as sim_cyclist_room from '../sim/cyclist-room.js';
import * as sim_drive from '../sim/drive.js';
import * as sim_examiner from '../sim/examiner.js';
import * as sim_intro_run from '../sim/intro-run.js';
import * as sim_jam from '../sim/jam.js';
import * as sim_junction_look from '../sim/junction-look.js';
import * as sim_junction_scene from '../sim/junction-scene.js';
import * as sim_kerb from '../sim/kerb.js';
import * as sim_roam from '../sim/roam.js';
import * as sim_place_spots from '../sim/place-spots.js';
import * as sim_player from '../sim/player.js';
import * as sim_situation_plan from '../sim/situation-plan.js';
import * as sim_traffic from '../sim/traffic.js';
import * as sim_street_events from '../sim/street-events.js';
import * as data_places from '../data/places.js';
import * as data_exam_areas from '../data/exam-areas.js';
import * as sim_trams from '../sim/trams.js';
import * as input_controls from '../input/controls.js';
import * as input_headtrack from '../input/headtrack.js';
import * as input_look from '../input/look.js';
import * as render_cockpit from '../render/cockpit.js';
import * as render_env from '../render/env.js';
import * as render_scenery from '../render/scenery.js';
import * as render_stream from '../render/stream.js';
import * as render_view from '../render/view.js';
import * as render_world from '../render/world.js';
import * as audio_sound from '../audio/sound.js';
import * as ui_area_map from '../ui/area-map.js';
import * as ui_actions from '../ui/actions.js';
import * as ui_dom from '../ui/dom.js';
import * as ui_hud from '../ui/hud.js';
import * as ui_menu from '../ui/menu.js';
import * as ui_onboard from '../ui/onboard.js';
import * as ui_report from '../ui/report.js';
import * as ui_seedui from '../ui/seedui.js';
import * as ui_camview from '../ui/camview.js';
import * as ui_settings from '../ui/settings.js';
import * as ui_tips from '../ui/tips.js';
import * as app_analytics from '../app/analytics.js';
import * as app_keys from '../app/keys.js';
import * as app_main from '../app/main.js';

const mods = {
  core_bays,
  core_carriageway,
  core_events,
  core_kerbs,
  core_map,
  core_roundabouts,
  core_state,
  core_util,
  sim_accident,
  sim_autopilot,
  sim_basictasks,
  sim_box_task,
  sim_cyclist_room,
  sim_drive,
  sim_examiner,
  sim_intro_run,
  sim_jam,
  sim_junction_look,
  sim_junction_scene,
  sim_kerb,
  sim_player,
  sim_place_spots,
  sim_roam,
  sim_situation_plan,
  sim_traffic,
  sim_street_events,
  data_places,
  data_exam_areas,
  sim_trams,
  input_controls,
  input_headtrack,
  input_look,
  render_cockpit,
  render_env,
  render_scenery,
  render_stream,
  render_view,
  render_world,
  audio_sound,
  ui_area_map,
  ui_actions,
  ui_dom,
  ui_hud,
  ui_menu,
  ui_onboard,
  ui_report,
  ui_seedui,
  ui_camview,
  ui_settings,
  ui_tips,
  app_analytics,
  app_keys,
  app_main,
};
window.fahrsim = mods;
for (const m of Object.values(mods)) {
  for (const k of Object.keys(m))
    if (!(k in window)) Object.defineProperty(window, k, { get: () => m[k], configurable: true });
}
window.SIMDBG = {
  ff(sec) {
    const { step } = app_main;
    const { DT, SIM } = core_state;
    const { EX } = sim_examiner;
    const { P } = sim_player;
    for (let i = 0, n = Math.round(sec / DT); i < n && SIM.state === 'drive'; i++) step(DT);
    return {
      t: EX.t,
      state: SIM.state,
      x: P.x,
      z: P.z,
      v: P.v * 3.6,
      faults: EX.faults.map((f) => f.code + ':' + f.sev),
    };
  },
};
