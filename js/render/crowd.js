import { fabrics } from './atlas.js';
import { AnimationMixer, Color, Group, Sphere } from 'three';
import { farCrowd } from './crowd-far.js';
import { inDetail } from './late-detail.js';
import { gait } from './gait.js';
import { rideClip } from './riding.js';
import { smooth01 } from '../core/util.js';

let pool = null;
let near = Infinity;
let far = null;
export const residents = ['leon', 'sara', 'paul', 'nina', 'jonas', 'lara'];
export const costumes = ['maya', 'sam', 'casual-walker', 'dog-walker', 'hiker', 'road-worker', ...residents];

export function pickPedestrianStyle(id) {
  const bucket = (Math.imul(id | 0, 2654435761) >>> 0) % 100;
  if (bucket < 28) return 6;
  if (bucket < 55) return 7;
  if (bucket < 77) return 8;
  if (bucket < 95) return 9;
  if (bucket < 99) return 11;
  return 10;
}

const tints = [0xffffff, 0xd9dde4, 0xf6ead8, 0xc4c8cc, 0xe3ecdf, 0xefdcd6, 0xb9c3d2].map((hex) => new Color(hex));
function clothTint(id) {
  return tints[(Math.imul(id | 0, 1597334677) >>> 8) % tints.length];
}

export function loadCrowd(
  scene,
  patch,
  { studio = false, reach = Infinity, capacity = 160, shadow = true, onPerson = () => {} } = {},
) {
  near = reach;
  far = null;
  const cloth = studio ? fabrics() : [];
  const group = new Group();
  group.name = 'pedestrians';
  group.userData.frozen = true;
  scene.add(group);
  const models = (pool = []);
  const light = [];
  return Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
    import('three/addons/utils/SkeletonUtils.js'),
  ])
    .then(([{ GLTFLoader }, { MeshoptDecoder }, { clone }]) => {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const urls = [
        new URL('../../assets/people/maya.glb', import.meta.url),
        new URL('../../assets/people/sam.glb', import.meta.url),
        new URL('../../assets/street/casual-walker.glb', import.meta.url),
        new URL('../../assets/street/dog-walker.glb', import.meta.url),
        new URL('../../assets/street/hiker.glb', import.meta.url),
        new URL('../../assets/street/road-worker.glb', import.meta.url),
        ...residents.map((id) => new URL(`../../assets/people/rocketbox/${id}.glb`, import.meta.url)),
      ];
      return Promise.all(
        urls.map(async (url, i) => {
          const resident = i >= 6;
          if (!studio && !resident) return;
          try {
            const { scene: source, animations } = await loader.loadAsync(url.href);
            const { walk, stand, stride } = resident
              ? {
                  walk: animations.find((a) => a.name === 'Walk'),
                  stand: animations.find((a) => a.name === 'Stand'),
                  stride: source.userData.stride,
                }
              : gait(source, animations.find((a) => a.name === 'walk') ?? animations[0]);
            const ride = resident ? rideClip(source, stand) : null;
            models[i] = {
              stride,
              active: 0,
              slots: [],
              create() {
                const body = clone(source);
                const bounds = new Sphere();
                const inView = (frustum) => body.userData.warming || frustum.intersectsSphere(bounds);
                let shirt;
                body.traverse((o) => {
                  if (!o.isMesh) return;
                  o.castShadow = o.receiveShadow = shadow;
                  o.frustumCulled = !studio;
                  if (!studio) o.intersectsFrustum = inView;
                  if (resident) {
                    o.material.envMapIntensity = 0.34;
                    if (o.material.alphaTest) o.material.alphaToCoverage = true;
                  } else if (i >= 2) o.material.color.setHex(0xc3b9b1);
                  if (o.material.name === 'shirt') {
                    shirt = o.material = o.material.clone();
                    shirt.roughness = 0.84;
                    shirt.map = cloth[i];
                  } else if (i < 2 && /bottom|trousers/i.test(o.material.name)) {
                    o.material.map = cloth[i === 1 ? 2 : 3];
                    o.material.color.setHex(i === 1 ? 0xabb9cb : 0x797886);
                    o.material.roughness = 0.86;
                  }
                  if (o.material.name.endsWith('body.body')) {
                    o.material.color.setHex(0xd0b5ac);
                    o.material.roughness = 0.8;
                  }
                  patch(o.material);
                });
                const mixer = new AnimationMixer(body);
                const action = mixer.clipAction(walk).play();
                const idle = mixer.clipAction(stand).play();
                const pedal = ride && mixer.clipAction(ride).play();
                const head = body.getObjectByName(resident ? 'Bip01_Head' : 'head');
                group.add(body);
                return { body, bounds, mixer, action, idle, pedal, head, shirt, base: head.quaternion.clone() };
              },
            };
            if (!studio) {
              const slot = models[i].create();
              slot.body.visible = false;
              models[i].slots.push(slot);
              light[i - 6] = { scene: clone(source), walk, stand };
              onPerson();
            }
          } catch (err) {
            console.warn('Pedestrian unavailable', costumes[i], err);
          }
        }),
      );
    })
    .then(async () => {
      if (studio || light.filter(Boolean).length < residents.length) return;
      const answer = await fetch(new URL('../../assets/people/crowd.bin', import.meta.url).href);
      far = await farCrowd(light, await answer.arrayBuffer(), { capacity, shadow });
      patch(far.mesh.material);
      scene.add(far.mesh);
    })
    .catch((err) => console.warn('Pedestrian renderer unavailable', err));
}

export async function warmCrowd(draw) {
  if (!pool) return draw();
  const hidden = pool.flatMap((m) => m?.slots ?? []).filter(({ body }) => !body.visible);
  if (!hidden.length) return draw();
  for (const { body } of hidden) body.userData.warming = body.visible = true;
  try {
    await draw();
  } finally {
    for (const { body } of hidden) body.userData.warming = body.visible = false;
  }
}

export function crowdStart() {
  far?.start();
  if (pool) for (const model of pool) if (model) model.active = 0;
}

export function crowdEnd() {
  far?.end();
  if (pool)
    for (const model of pool)
      if (model) {
        for (let i = model.active; i < model.slots.length; i++) model.slots[i].body.visible = false;
      }
}

export function drawAdult(v, y, time, distanceSquared = 0, shown = v) {
  const style = v.costume ?? pickPedestrianStyle(v.id);
  const model = pool?.[style];
  if (!inDetail(v, distanceSquared) || !model) return false;
  const scale = 0.96 + (v.id % 9) * 0.01;
  const cycle = (shown.distance ?? time * v.v) / (model.stride * scale) + v.id * 0.341;
  v._close = distanceSquared < (v._close ? near + 3 : near) ** 2;
  if (!v._close) return far ? far.add(style - 6, v, y, scale, cycle, clothTint(v.id), shown) : false;
  const index = model.active++;
  const slot = (model.slots[index] ??= model.create());
  const { body, bounds, shirt, head, mixer, action, idle, pedal, base } = slot;
  body.visible = true;
  body.position.set(shown.x, y, shown.z);
  bounds.center.set(shown.x, y + 0.95, shown.z);
  bounds.radius = 1.65;
  body.rotation.y = Math.PI / 2 - shown.h;
  body.scale.setScalar(scale);
  const period = distanceSquared > 65 ** 2 ? 1 / 12 : distanceSquared > 32 ** 2 ? 1 / 24 : 0;
  if (body.userData.personId === v.id && time >= slot.poseTime && time - slot.poseTime < period) {
    body.updateMatrixWorld(true);
    return true;
  }
  slot.poseTime = time;
  body.userData.personId = v.id;
  body.userData.style = style;
  if (shirt) shirt.color.setHex(v.color ?? 0x386058).multiplyScalar(1.7);
  head.quaternion.copy(base);
  action.time = (cycle - Math.floor(cycle)) * action.getClip().duration;
  idle.time = (time + v.id * 0.321) % idle.getClip().duration;
  const moving = smooth01(v.v / 0.9);
  action.weight = moving;
  idle.weight = 1 - moving;
  if (pedal) pedal.weight = 0;
  mixer.update(0);
  base.copy(head.quaternion);
  const glance = v.glance ?? Math.sin(time * 2.7 + v.id) * (v.state === 'wait' || v.state === 'kerb' ? 0.68 : 0.11);
  if (style >= 6) head.rotateX(-glance);
  else head.rotateY(glance);
  body.updateMatrixWorld(true);
  return true;
}

export function drawRider(v, y, time, distanceSquared, turn, shown) {
  v._close = distanceSquared < (v._close ? near + 3 : near) ** 2;
  const style = pickPedestrianStyle(v.id);
  const model = pool?.[style];
  if (!inDetail(v, distanceSquared) || !v._close || !model) return false;
  const slot = (model.slots[model.active++] ??= model.create());
  const { body, bounds, head, mixer, action, idle, pedal, base } = slot;
  body.visible = true;
  body.position.set(shown.x, y, shown.z);
  bounds.center.set(body.position.x, y + 0.95, body.position.z);
  bounds.radius = 1.65;
  body.rotation.y = Math.PI / 2 - shown.h;
  body.scale.setScalar(1);
  slot.poseTime = -1;
  body.userData.personId = null;
  head.quaternion.copy(base);
  action.weight = idle.weight = 0;
  pedal.weight = 1;
  pedal.time = turn - Math.floor(turn);
  mixer.update(0);
  base.copy(head.quaternion);
  head.rotateX(-0.12 * Math.sin(time * 0.9 + v.id));
  body.updateMatrixWorld(true);
  return true;
}
