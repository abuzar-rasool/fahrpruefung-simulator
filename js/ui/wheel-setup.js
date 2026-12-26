import { SIM } from '../core/state.js';
import { INPUT } from '../input/controls.js';
import { connectedPads, wheelOf } from '../input/pedals.js';
import { pedalShown, setupStep, startSetup } from '../input/pedal-setup.js';
import { $, $$, bi } from './dom.js';

const SAY = {
  plug: ['Schließe das Lenkrad an und drücke einen Knopf.', 'Plug in the wheel and press a button.'],
  feet: ['Nimm die Füße von den Pedalen.', 'Take your feet off the pedals.'],
  gas: ['Tritt das Gas ganz durch.', 'Press the gas all the way down.'],
  brake: ['Tritt die Bremse ganz durch.', 'Press the brake all the way down.'],
  clutch: ['Tritt die Kupplung ganz durch.', 'Press the clutch all the way down.'],
  release: ['Jetzt loslassen.', 'Now let go.'],
  done: [
    'Fertig. Das Spiel merkt sich die Pedale für dieses Lenkrad.',
    'Done. The game remembers the pedals for this wheel.',
  ],
};
const VIEW = { setup: null, said: '', last: 0 };

const manual = () => SIM.opt.trans === 'manual';
const nameOf = (id) => id.replace(/\s*\([^()]*vendor:.*$/i, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '');
const knownRest = (id) => (INPUT.pad?.id === id ? INPUT.pad.rest : null);

function begin() {
  VIEW.setup = startSetup(manual());
  VIEW.said = '';
}

function end() {
  VIEW.setup = null;
  $('wheelSetup').hidden = true;
  $('bWheel').setAttribute('aria-expanded', 'false');
}

function draw(setup, pads) {
  const axes = pads.find((g) => g.index === setup.index)?.axes || [];
  const step = setup.say === 'release' ? setup.steps.find((name) => !setup.found[name]) : setup.say;
  for (const row of $$('#wheelSetup [data-pedal]')) {
    const { pedal } = row.dataset;
    row.hidden = !setup.steps.includes(pedal);
    row.classList.toggle('now', pedal === step);
    row.querySelector('progress').value = pedalShown(setup, pedal, axes) || 0;
  }
  if (VIEW.said === setup.say) return;
  VIEW.said = setup.say;
  const [de, en] = SAY[setup.say];
  $('wheelSay').innerHTML = bi(de, en);
  $('bWheelNoClutch').hidden = setup.say !== 'clutch';
  $('bWheelClose').innerHTML = setup.done ? bi('Schließen', 'Close') : bi('Abbrechen', 'Cancel');
}

function tick(now, save) {
  requestAnimationFrame((t) => tick(t, save));
  const dt = Math.min(0.1, (now - VIEW.last) / 1000);
  VIEW.last = now;
  if ($('settings').hidden) {
    if (VIEW.setup) end();
    return;
  }
  const pads = connectedPads();
  const wheel = wheelOf(pads);
  $('wheelRow').hidden = !wheel && !VIEW.setup;
  if (wheel) $('wheelName').textContent = nameOf(wheel.id);
  const { setup } = VIEW;
  if (!setup) return;
  if (!setup.done) {
    setupStep(setup, pads, dt, knownRest);
    if (setup.done) {
      SIM.opt.pedals = { ...SIM.opt.pedals, [setup.id]: setup.found };
      save();
    }
  }
  draw(setup, pads);
}

export function bindWheelSetup(save) {
  $('bWheel').addEventListener('click', () => {
    begin();
    $('wheelSetup').hidden = false;
    $('bWheel').setAttribute('aria-expanded', 'true');
    $('bWheelAgain').focus({ preventScroll: true });
    $('wheelSetup').scrollIntoView({ block: 'nearest' });
  });
  $('bWheelAgain').addEventListener('click', begin);
  $('bWheelNoClutch').addEventListener('click', () => (VIEW.setup.steps = ['gas', 'brake']));
  $('bWheelClose').addEventListener('click', () => {
    end();
    $('bWheel').focus({ preventScroll: true });
  });
  $('oTrans').addEventListener('change', () => VIEW.setup && begin());
  requestAnimationFrame((t) => tick(t, save));
}
