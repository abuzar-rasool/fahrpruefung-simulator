import { fabrics } from './atlas.js';
import { AnimationMixer, Group, Sphere } from 'three';
import { gait } from './gait.js';
import { smooth01 } from '../core/util.js';

let pool;
let near = Infinity;
export const residents = ['leon', 'sara', 'paul', 'nina', 'jonas', 'lara'];
export const costumes = ['maya', 'sam', 'casual-walker', 'dog-walker', 'hiker', 'road-worker', ...residents];

export function pickPedestrianStyle(id) {
  const bucket = (Math.imul(id | 0, 2654435761) >>> 0) % 100;
  if (bucket < 25) return 6;
  if (bucket < 50) return 7;
  if (bucket < 70) return 8;
  if (bucket < 84) return 9;
  if (bucket < 93) return 1;
  if (bucket < 97) return 11;
  if (bucket < 99) return 0;
  return 10;
}

export function loadCrowd(scene, patch, studio = false, reach = Infinity) {
  near = reach;
  const cloth = fabrics();
  const group = new Group();
  group.name = 'pedestrians';
  group.userData.frozen = true;
  scene.add(group);
  const models = (pool = []);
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
          if (!studio && !resident && i >= 2) return;
          try {
            const { scene: source, animations } = await loader.loadAsync(url.href);
            const { walk, stand, stride } = resident
              ? {
                  walk: animations.find((a) => a.name === 'Walk'),
                  stand: animations.find((a) => a.name === 'Stand'),
                  stride: source.userData.stride,
                }
              : gait(source, animations.find((a) => a.name === 'walk') ?? animations[0]);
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
                  o.castShadow = o.receiveShadow = near === Infinity;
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
                const head = body.getObjectByName(resident ? 'Bip01_Head' : 'head');
                group.add(body);
                return { body, bounds, mixer, action, idle, head, shirt, base: head.quaternion.clone() };
              },
            };
            if (!studio) {
              const slot = models[i].create();
              slot.body.visible = false;
              models[i].slots.push(slot);
            }
          } catch (err) {
            console.warn('Pedestrian unavailable', costumes[i], err);
          }
        }),
      );
    })
    .catch((err) => console.warn('Pedestrian renderer unavailable', err));
}

export function warmCrowd(draw) {
  if (!pool) return;
  const hidden = pool.flatMap((m) => m?.slots ?? []).filter(({ body }) => !body.visible);
  if (!hidden.length) return;
  for (const { body } of hidden) body.userData.warming = body.visible = true;
  try {
    draw();
  } finally {
    for (const { body } of hidden) body.userData.warming = body.visible = false;
  }
}

export function crowdStart() {
  if (pool) for (const model of pool) if (model) model.active = 0;
}

export function crowdEnd() {
  if (pool)
    for (const model of pool)
      if (model) {
        for (let i = model.active; i < model.slots.length; i++) model.slots[i].body.visible = false;
      }
}

export function drawAdult(v, y, time, distanceSquared = 0) {
  if (distanceSquared > near ** 2) return false;
  const style = v.costume ?? pickPedestrianStyle(v.id);
  const model = pool?.[style];
  if (!model) return false;
  const index = model.active++;
  const slot = (model.slots[index] ??= model.create());
  const { body, bounds, shirt, head, mixer, action, idle, base } = slot;
  const scale = 0.96 + (v.id % 9) * 0.01;
  body.visible = true;
  body.position.set(v.x, y, v.z);
  bounds.center.set(v.x, y + 0.95, v.z);
  bounds.radius = 1.65;
  body.rotation.y = Math.PI / 2 - v.h;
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
  const cycle = (v.distance ?? time * v.v) / (model.stride * scale) + v.id * 0.341;
  action.time = (cycle - Math.floor(cycle)) * action.getClip().duration;
  idle.time = (time + v.id * 0.321) % idle.getClip().duration;
  const moving = smooth01(v.v / 0.9);
  action.weight = moving;
  idle.weight = 1 - moving;
  mixer.update(0);
  base.copy(head.quaternion);
  const glance = v.glance ?? Math.sin(time * 2.7 + v.id) * (v.state === 'wait' || v.state === 'kerb' ? 0.68 : 0.11);
  if (style >= 6) head.rotateX(-glance);
  else head.rotateY(glance);
  body.updateMatrixWorld(true);
  return true;
}
