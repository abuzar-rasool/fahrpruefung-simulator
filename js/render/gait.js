import {
  AnimationClip,
  AnimationMixer,
  Quaternion,
  Vector3,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from 'three';
import { smooth01, TAU, addAll } from '../core/util.js';

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const rotation = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const worldQ = (o) => o.getWorldQuaternion(new Quaternion());
const point = (o) => o.getWorldPosition(new Vector3());
const orient = (o, q) => o.quaternion.copy(worldQ(o.parent).invert()).multiply(q);
const position = (o, p) => o.position.copy(o.parent.worldToLocal(p));
function segment(a, b) {
  const axis = point(b).sub(point(a));
  const len = axis.length();
  const rest = worldQ(a);
  axis.normalize();
  return {
    len,
    aim(dir) {
      const q = new Quaternion().setFromUnitVectors(axis, dir.normalize()).multiply(rest);
      orient(a, q);
    },
  };
}

export function footfall(u, length) {
  const step = length * 0.24;
  if (u < 0.55) {
    const toe = smooth01((u - 0.39) / 0.16);
    const heel = 1 - smooth01(u / 0.105);
    return [step - length * u, 0.063 * toe + 0.012 * heel, 0.41 * toe - 0.21 * heel];
  }
  const t = (u - 0.55) / 0.45;
  const arc = Math.sin(t * Math.PI);
  const a = step - length * 0.55;
  return [
    a + (step - a) * smooth01(t) - 0.45 * length * t * (1 - t) * (1 - 2 * t),
    0.063 * (1 - t) + 0.012 * t + 0.059 * arc,
    0.41 - 0.62 * smooth01((t - 0.18) / 0.72) + 0.23 * Math.sin(t * TAU),
  ];
}

function fitInnerSeams(body) {
  body.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    const bones = mesh.skeleton.bones;
    const left = bones.findIndex((b) => b.name === 'thigh_L');
    const right = bones.findIndex((b) => b.name === 'thigh_R');
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y < -0.4 || y > -0.13) continue;
      const bone = skinIndex.getX(i);
      if (bone !== left && bone !== right) continue;
      const side = bone === left ? 1 : -1;
      const x = position.getX(i) * side;
      if (x < 0) position.setX(i, side * Math.min(0.024, -x * 0.22));
      if (skinIndex.getY(i) === (bone === left ? right : left)) {
        const weight = skinWeight.getY(i) * (1 - smooth01((y + 0.22) / 0.09));
        skinWeight.setX(i, skinWeight.getX(i) + weight);
        skinWeight.setY(i, skinWeight.getY(i) - weight);
      }
    }
    position.needsUpdate = skinWeight.needsUpdate = true;
  });
}

export function gait(body, source) {
  const find = (name) => body.getObjectByName(name);
  const tevy = !!find('hips');
  const pelvis = find(tevy ? 'hips' : 'pelvis');
  const spine = find(tevy ? 'chest' : 'spine_03');
  const head = find('head');
  const origin = point(pelvis);
  if (tevy) fitInnerSeams(body);
  const hipRest = worldQ(pelvis);
  const chestRest = worldQ(spine);
  const headRest = worldQ(head);
  const stride = (1.21 * origin.y) / 0.94;
  const joints = [pelvis, spine, head];
  const sides = ['l', 'r'].map((side, i) => {
    const [thigh, knee, foot, arm, elbow, hand] = ['thigh', 'calf', 'foot', 'upperarm', 'lowerarm', 'hand'].map((n) =>
      find((tevy && n === 'lowerarm' ? 'forearm' : n) + '_' + (tevy ? side.toUpperCase() : side)),
    );
    joints.push(thigh, knee, foot, arm, elbow);
    return {
      sign: i ? -1 : 1,
      thigh,
      knee,
      foot,
      arm,
      elbow,
      hand,
      ankle: point(foot),
      sole: worldQ(foot),
      upper: segment(thigh, knee),
      bicep: null,
      forearm: null,
      lower: segment(knee, foot),
    };
  });
  const mixer = new AnimationMixer(body);
  mixer.clipAction(source).play();
  mixer.setTime(0);
  for (const s of sides) {
    s.bicep = segment(s.arm, s.elbow);
    s.forearm = segment(s.elbow, s.hand);
    if (tevy) {
      s.hand.rotateZ(-0.14 * s.sign);
      const side = s.sign === 1 ? 'L' : 'R';
      for (const finger of ['index', 'middle', 'ring', 'pinky']) {
        find(finger + '_01_' + side).rotateX(0.21);
        find(finger + '_02_' + side).rotateX(0.39);
        find(finger + '_03_' + side).rotateX(0.18);
      }
    }
  }
  const tracks = [];
  for (const o of joints) {
    tracks.push([o, 'quaternion', QuaternionKeyframeTrack]);
    if (o === pelvis || o.name.startsWith('foot_')) tracks.push([o, 'position', VectorKeyframeTrack]);
  }
  function pose(t, m) {
    const phase = t * TAU;
    const wave = Math.cos(phase) * m;
    const shift = Math.sin(phase) * m;
    const centre = origin.clone();
    centre.x += 0.025 * shift;
    centre.y -= 0.01 + 0.009 * m + 0.039 * wave * wave;
    position(pelvis, centre);
    orient(
      pelvis,
      rotation(Y, -0.097 * wave)
        .multiply(rotation(Z, -0.04 * shift))
        .multiply(hipRest),
    );
    orient(
      spine,
      rotation(Y, 0.105 * wave)
        .multiply(rotation(X, 0.047 * m))
        .multiply(rotation(Z, 0.017 * shift))
        .multiply(chestRest),
    );
    orient(head, rotation(Y, 0.025 * wave).multiply(headRest));
    for (const s of sides) {
      const { sign, thigh, foot, ankle, sole, upper, lower } = s;
      const [z, y, pitch] = footfall((t + (sign === 1 ? 0 : 0.5)) % 1, stride);
      const target = new Vector3(sign * (0.112 - 0.058 * m), ankle.y + y * m, ankle.z + z * m + sign * 0.036 * (1 - m));
      const delta = target.clone().sub(point(thigh));
      const distance = delta.length();
      const f = delta.clone().normalize();
      const along = (upper.len ** 2 - lower.len ** 2 + distance ** 2) / (2 * distance);
      const bend = Math.sqrt(Math.max(0, upper.len ** 2 - along ** 2));
      const axis = Z.clone().addScaledVector(f, -f.z).normalize();
      const knee = f.multiplyScalar(along).addScaledVector(axis, bend);
      upper.aim(knee.clone());
      lower.aim(delta.sub(knee));
      position(foot, target);
      orient(foot, rotation(X, pitch * m).multiply(sole));
      const swing = sign * (0.31 * wave + 0.07 * shift);
      s.bicep.aim(new Vector3((tevy ? 0.21 : 0.195) * sign, -1, -0.15 - swing));
      s.forearm.aim(new Vector3((tevy ? 0.035 : 0.06) * sign, -1, 0.19 - 1.22 * swing));
    }
  }
  function bake(name, n, m) {
    const times = [];
    const values = tracks.map(() => []);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      times.push(t);
      pose(t, m);
      tracks.forEach(([o, k], j) => addAll(values[j], o[k].toArray()));
    }
    return new AnimationClip(
      name,
      1,
      tracks.map(([o, k, Track], j) => new Track(o.name + '.' + k, times, values[j])),
    );
  }
  return { stride, walk: bake('Walk', 40, 1), stand: bake('Stand', 1, 0) };
}
