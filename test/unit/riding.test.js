import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, Vector3 } from 'three';
import { CRANK, pedalAt, rideClip } from '../../js/render/riding.js';
import { residents } from '../../js/render/crowd.js';
import { resident } from '../../tools/build_crowd.js';

for (const id of residents)
  test(`${id} rides with feet on the pedals and hands on the handlebar`, async () => {
    const { scene, animations } = await resident(id);
    const clip = rideClip(
      scene,
      animations.find((a) => a.name === 'Stand'),
    );
    const mixer = new AnimationMixer(scene);
    const ride = mixer.clipAction(clip).play();
    const at = (name) => scene.getObjectByName(name).getWorldPosition(new Vector3());
    for (let turn = 0; turn < 1; turn += 0.125) {
      ride.time = turn;
      mixer.update(0);
      scene.updateMatrixWorld(true);
      for (const [letter, side] of Object.entries({ L: 1, R: -1 })) {
        assert.ok(at(`Bip01_${letter}_Foot`).distanceTo(pedalAt(turn, side)) < 0.17, `${letter} foot at ${turn}`);
        const hand = at(`Bip01_${letter}_Hand`);
        assert.ok(hand.y > 0.98 && hand.y < 1.2 && hand.z > 0.15 && hand.x * side > 0.15, `${letter} hand at ${turn}`);
      }
      assert.ok(at('Bip01_Head').y > 1.45 && at('Bip01_Head').y < 1.8);
      assert.ok(at('Bip01_L_Calf').z > at('Bip01_L_Thigh').z, 'knees bend to the front');
    }
  });

test('the pedals turn forwards: the upper foot moves ahead', () => {
  const top = [0, 0.25, 0.5, 0.75].find((turn) => pedalAt(turn, 1).y > CRANK.y + 0.1);
  assert.ok(pedalAt(top + 0.05, 1).z > pedalAt(top, 1).z);
});
