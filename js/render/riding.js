import {
  AnimationClip,
  AnimationMixer,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { cycleModels } from './furniture.js';
import { addAll } from '../core/util.js';

const PEDAL_FRAMES = 16;
export const CRANK = { x: -0.05, y: 0.3, r: 0.17, side: 0.12 };
const HIP = new Vector3(0, 1.04, -0.23);
const GRIP = { x: 0.25, y: 1.09, z: 0.33 };
const ANKLE = { back: 0.075, up: 0.1 };
const LEAN = { Bip01_Spine: 0.2, Bip01_Spine1: 0.16, Bip01_Spine2: 0.12, Bip01_Neck: -0.12, Bip01_Head: -0.3 };
const ACROSS = new Vector3(1, 0, 0);
const KNEE = new Vector3(0, 0.25, 1);
const ELBOW = new Vector3(0, -1, -0.45);

const SIDES = Object.entries({ L: 1, R: -1 });

const at = (bone) => bone.getWorldPosition(new Vector3());

function turnBy(bone, turn) {
  const parent = bone.parent.getWorldQuaternion(new Quaternion());
  const own = bone.getWorldQuaternion(new Quaternion());
  bone.quaternion.copy(parent.invert().multiply(turn.multiply(own)));
  bone.updateWorldMatrix(false, true);
}

function aim(bone, tip, goal) {
  const from = at(bone);
  const now = at(tip).sub(from).normalize();
  turnBy(bone, new Quaternion().setFromUnitVectors(now, goal.clone().sub(from).normalize()));
}

function bendPoint(root, goal, upper, lower, pole) {
  const line = goal.clone().sub(root);
  const reach = Math.min(line.length(), (upper + lower) * 0.998);
  line.normalize();
  const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  const along = (upper * upper + reach * reach - lower * lower) / (2 * reach);
  const off = Math.sqrt(Math.max(0, upper * upper - along * along));
  return root.clone().addScaledVector(line, along).addScaledVector(out, off);
}

function reachFor(upper, lower, end, goal, pole) {
  const root = at(upper);
  const middle = at(lower);
  const bend = bendPoint(root, goal, root.distanceTo(middle), middle.distanceTo(at(end)), pole);
  aim(upper, lower, bend);
  aim(lower, end, goal);
}

export function pedalAt(turn, side) {
  const angle = turn * Math.PI * 2 + (side > 0 ? Math.PI : 0);
  return new Vector3(side * CRANK.side, CRANK.y - Math.sin(angle) * CRANK.r, CRANK.x + Math.cos(angle) * CRANK.r);
}

function ridePose(body, bones, turn) {
  for (const [name, angle] of Object.entries(LEAN))
    turnBy(bones[name], new Quaternion().setFromAxisAngle(ACROSS, angle));
  const hips = at(bones.Bip01_L_Thigh).add(at(bones.Bip01_R_Thigh)).multiplyScalar(0.5);
  const root = bones.Bip01_Pelvis.parent;
  const place = at(root).add(HIP).sub(hips);
  root.position.copy(root.parent.worldToLocal(place));
  root.updateWorldMatrix(false, true);
  for (const [letter, side] of SIDES) {
    const limb = (part) => bones[`Bip01_${letter}_${part}`];
    const pedal = pedalAt(turn, side);
    const ankle = pedal.clone().add(new Vector3(0, ANKLE.up, -ANKLE.back));
    reachFor(limb('Thigh'), limb('Calf'), limb('Foot'), ankle, KNEE);
    const toe = pedal.clone().add(new Vector3(0, 0.02, 0.06));
    aim(limb('Foot'), limb('Toe0'), toe);
    const grip = new Vector3(side * GRIP.x, GRIP.y, GRIP.z - 0.06);
    reachFor(limb('UpperArm'), limb('Forearm'), limb('Hand'), grip, ELBOW.clone().setX(side * 0.5));
    aim(limb('Hand'), limb('Finger2'), new Vector3(side * GRIP.x, GRIP.y - 0.02, GRIP.z + 0.06));
  }
}

export function rideClip(source, stand) {
  const bones = {};
  source.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  const home = Object.values(bones).map((bone) => [bone, bone.position.clone(), bone.quaternion.clone()]);
  const root = bones.Bip01_Pelvis.parent;
  const times = [];
  const turns = new Map(Object.values(bones).map((bone) => [bone, []]));
  const places = [];
  for (let frame = 0; frame <= PEDAL_FRAMES; frame++) {
    const mixer = new AnimationMixer(source);
    mixer.clipAction(stand).play();
    mixer.update(0);
    source.updateMatrixWorld(true);
    ridePose(source, bones, frame / PEDAL_FRAMES);
    times.push(frame / PEDAL_FRAMES);
    for (const [bone, list] of turns) addAll(list, bone.quaternion.toArray());
    addAll(places, root.position.toArray());
    mixer.stopAllAction();
    mixer.uncacheRoot(source);
  }
  for (const [bone, position, quaternion] of home) {
    bone.position.copy(position);
    bone.quaternion.copy(quaternion);
  }
  source.updateMatrixWorld(true);
  const tracks = [new VectorKeyframeTrack(root.name + '.position', times, places)];
  for (const [bone, list] of turns) tracks.push(new QuaternionKeyframeTrack(bone.name + '.quaternion', times, list));
  return new AnimationClip('Ride', 1, tracks);
}

export function cycleMeshes(add) {
  const { frame, gear, wheel, pedals } = cycleModels();
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.25 });
  const plain = new MeshLambertMaterial({ vertexColors: true });
  add('cycleFrame', frame, paint, true, 40, true);
  add('cycleGear', gear, plain, false, 40, true);
  add('cycleWheel', wheel, plain, false, 80, true);
  add('cyclePedals', pedals, plain, false, 40, false);
}
