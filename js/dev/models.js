import { streetAsset } from '../render/street-assets.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { residents, costumes, loadCrowd, crowdStart, drawAdult, crowdEnd } from '../render/crowd.js';
import { propsLoad, propMaterials } from '../render/props.js';
import { TREE_VARS, makeTrees, treeMaterials, WIND } from '../render/trees.js';
import { TR } from '../sim/traffic.js';

const $ = (s) => document.querySelector(s);
const renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const room = new RoomEnvironment();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(room, 0.05).texture;
room.dispose();
pmrem.dispose();
scene.environmentIntensity = 0.46;
const camera = new THREE.PerspectiveCamera(33, 1, 0.02, 250);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI / 2 - 0.012;
orbit.minDistance = 0.3;
const sun = new THREE.DirectionalLight(0xfff1de, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0002;
sun.shadow.radius = 3;
const sky = new THREE.HemisphereLight(0xe4efff, 0xb7afac, 1.3);
const rim = new THREE.DirectionalLight(0xe3f5ff, 2);
rim.position.set(-2, 3, -4);
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new THREE.ShadowMaterial({ opacity: 0.27 }),
);
floor.receiveShadow = true;
const subject = new THREE.Group();
const cars = new THREE.Group();
scene.add(floor, subject, sun, sky, rim, cars);
const people = new THREE.Group();
scene.add(people);
loadCrowd(people, () => {}, { studio: true });
const geo = propsLoad();
const materials = propMaterials();
const trees = treeMaterials(makeTrees(true));
const names = ['Linden', 'Linden II', 'Birch', 'Birch II', 'Chestnut', 'Chestnut II', 'Poplar', 'Spruce', 'Spruce II'];
const categories = {
  Pedestrians: { sam: 'Sam', maya: 'Maya' },
  Vehicles: {
    hatch: 'Hatchback',
    'original-suv': 'SUV',
    estate: 'Estate',
    van: 'Van',
    vanp: 'Panel van',
    police: 'Police',
    rtw: 'Ambulance',
    dvan: 'Delivery van',
    bus: 'City bus',
    truck: 'Truck',
  },
  Trees: Object.fromEntries(TREE_VARS.map((n, i) => [n, names[i]])),
  'Street props': Object.fromEntries(
    Object.keys(geo)
      .filter((n) => !/_wood1?$|_leaf$|_poster$|_glass$|_lit$/.test(n))
      .map((n) => [n, (n[0].toUpperCase() + n.slice(1)).replaceAll('_', ' ')]),
  ),
};

const pack = {
  Pedestrians: {
    ...Object.fromEntries(residents.map((id) => [id, id[0].toUpperCase() + id.slice(1)])),
    'casual-walker': 'Hoodie',
    'dog-walker': 'Weekend walk',
    hiker: 'Hiker',
    'road-worker': 'Road worker',
  },
  Vehicles: {
    'estate-car': 'Family estate',
    hatchback: 'City hatchback',
    suv: 'Crossover',
    'family-sedan': 'Saloon',
    'family-minivan': 'Family minivan',
    'delivery-van': 'Delivery van XL',
    'electric-gt': 'Electric GT',
  },
  Trees: {
    'european-beech': 'European beech',
    'silver-birch': 'Silver birch',
    'plane-tree': 'Plane tree',
    'horse-chestnut': 'Horse chestnut',
  },
  'Street props': {
    'bike-parking': 'Cycle parking',
    'bus-stop': 'Bus stop',
    'city-bicycle': 'City bicycle',
    'electric-kick-scooter': 'E-scooter',
    'a-frame-chalkboard-sign': 'Chalkboard',
  },
};
for (const name of Object.keys(pack)) categories[name] = { ...pack[name], ...categories[name] };

let wheels = [];
let waiting = false;
let local;
let localMixer;
let request = 0;
let category;
let key;
let extent;
let centre;
let distance;
let front;
let traffic;
let ready;
let time = 0;
let pause = false;
let angle = 0;
let warm = false;
const model = $('#model');
const speed = $('#speed');
const tabs = Object.keys(categories).map((name) => {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => choose(name, Object.keys(categories[name])[0]);
  $('nav').append(b);
  return b;
});
function fit() {
  camera.aspect = innerWidth / innerHeight;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.updateProjectionMatrix();
  distance =
    extent *
    Math.max(2.26, (2.03 / camera.aspect) * (category === 'Pedestrians' ? 0.47 : 1)) *
    (innerWidth < 580 ? 1.27 : 1);
  const a = front + [0.64, Math.PI / 2, 0][angle];
  orbit.target.set(0, centre, 0);
  camera.position.set(
    distance * Math.sin(a),
    centre + distance * (category === 'Pedestrians' ? 0.07 : 0.21),
    distance * Math.cos(a),
  );
  orbit.maxDistance = distance * 3;
  orbit.update();
  $('#angle').textContent = ['Side', 'Front', 'Orbit'][angle];
}
function mesh(name, mat) {
  const m = new THREE.Mesh(geo[name], mat);
  m.castShadow = m.receiveShadow = true;
  subject.add(m);
}
async function choose(name, id) {
  request++;
  localMixer = null;
  $('#notice').textContent = '';
  category = name;
  key = id;
  history.replaceState(null, '', '#' + key);
  tabs.forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === name)));
  model.replaceChildren(...Object.entries(categories[name]).map(([value, label]) => new Option(label, value)));
  model.hidden = false;
  model.value = key;
  $('#category').textContent = name.toUpperCase() + '   /   ' + String(model.selectedIndex + 1).padStart(2, '0');
  $('h1').textContent = categories[name][key];
  subject.clear();
  subject.position.set(0, 0, 0);

  wheels = [];
  const ensemble = ['bike-parking', 'bus-stop'].includes(key);
  const packed = !ensemble && name !== 'Pedestrians' && Object.hasOwn(pack[name], id);
  waiting = packed;
  people.visible = !packed && name === 'Pedestrians';
  cars.visible = !packed && name === 'Vehicles';
  front = cars.visible ? Math.PI / 2 : 0;
  time = 0;
  angle = 0;
  extent = 1.84;
  centre = 0.91;
  const fixed = name === 'Street props';
  invalidate();
  $('#play').hidden = fixed;
  speed.hidden = fixed;
  if (packed) {
    $('output').textContent = 'Loading…';
    const asset = await streetAsset(id);
    if (key !== id) return;
    waiting = false;
    subject.add(asset.scene);
    invalidate();
    {
      const box = new THREE.Box3().setFromObject(subject);
      const size = box.getSize(new THREE.Vector3());
      extent = Math.max(size.x, size.y, size.z);
      centre = size.y / 2;
      subject.position.copy(box.getCenter(new THREE.Vector3())).negate();
      subject.position.y = -box.min.y;
      if (name === 'Vehicles')
        asset.scene.traverse((o) => {
          if (/^wheel_[FR][LR]$/.test(o.name)) wheels.push(o);
        });
    }
  } else if (cars.visible) {
    $('output').textContent = 'Loading…';
    ready ??= import('../render/world.js').then(async (world) => {
      await new Promise((resolve) => world.loadModels(resolve));
      world.vehInit(cars, null, true);
      return world;
    });
    traffic = await ready;
    if (key !== id) return;
    TR.veh = [
      {
        id: 1,
        type: ['truck', 'bus'].includes(key) ? key : 'car',
        _k: key.replace('original-', ''),
        _klo: key,
        x: 0,
        z: 0,
        h: 0,
        v: 2,
        color: 0x457ba9,
        _c: ['police', 'rtw'].includes(key) ? 0xffffff : 0x326795,
        haz: true,
      },
    ];
    extent = key === 'bus' ? 12 : key === 'truck' ? 9 : key === 'hatch' ? 4.4 : 5.4;
    centre = extent * 0.16;
  } else if (!people.visible) {
    if (ensemble) {
      const add = (id, x, z, ry = 0) => {
        const m = new THREE.Mesh(geo[id], materials[id] || materials.base);
        m.position.set(x, 0, z);
        m.rotation.y = ry;
        m.castShadow = m.receiveShadow = !id.endsWith('glass');
        subject.add(m);
      };
      if (key === 'bike-parking') {
        add('bikerack', 0, 0);
        add('bicycle', -0.845, 0.04, Math.PI / 2);
        add('bicycle', 1.155, -0.05, -Math.PI / 2);
      } else {
        for (const id of ['shelter', 'shelter_glass', 'shelter_lit']) add(id, 0, 0);
        add('haltestelle', 3.24, 0.78);
        add('bin', -2.7, 0.18);
      }
    } else if (fixed) {
      for (const k of [key, key + '_poster', key + '_lit', key + '_glass'])
        if (geo[k]) mesh(k, materials[k] || materials.base);
    } else {
      mesh(key + '_leaf', trees.leaf);
      mesh(key + '_wood', trees.wood);
    }
    const box = new THREE.Box3().setFromObject(subject);
    const size = box.getSize(new THREE.Vector3());
    extent = Math.max(size.x, size.y, size.z);
    centre = size.y / 2;
    subject.position.copy(box.getCenter(new THREE.Vector3())).negate();
    subject.position.y = -box.min.y;
  }
  setup();
}
function setup() {
  sun.position.set(3, warm ? 1.8 : 5, 4).multiplyScalar(extent);
  const r = extent * 1.25;
  Object.assign(sun.shadow.camera, { left: -r, right: r, bottom: -r, top: r, near: 0.01, far: extent * 12 });
  sun.shadow.normalBias = 0.001 * extent;
  sun.shadow.camera.updateProjectionMatrix();
  fit();
}
function localAction() {
  if (!localMixer) return;
  localMixer.stopAllAction();
  localMixer.clipAction(local.animations[model.selectedIndex]).play();
  time = 0;
}
async function inspect(file) {
  if (!file) return;
  const token = ++request;
  try {
    if (!/\.glb$/i.test(file.name)) throw new Error();
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (/^(blob:|data:)/i.test(url)) return url;
      throw new Error('External files are disabled');
    });
    const asset = await new GLTFLoader(manager)
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(await file.arrayBuffer(), '');
    if (request !== token) return;
    const box = new THREE.Box3().setFromObject(asset.scene);
    const size = box.getSize(new THREE.Vector3());
    const length = Math.max(size.x, size.y, size.z);
    if (!(length > 0 && Number.isFinite(length))) throw new Error();
    if (local) {
      const disposed = new Set();
      local.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.skeleton?.dispose();
        for (const m of [].concat(o.material)) {
          if (disposed.has(m)) continue;
          disposed.add(m);
          for (const map of Object.values(m)) if (map?.isTexture) map.dispose();
          m.dispose();
        }
      });
    }
    asset.scene.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    local = asset;
    localMixer = asset.animations.length ? new THREE.AnimationMixer(asset.scene) : null;
    subject.clear();
    const scale = 2 / length;
    const wrap = new THREE.Group();
    wrap.scale.setScalar(scale);
    wrap.add(asset.scene);
    subject.add(wrap);
    subject.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
    subject.position.y = -box.min.y * scale;
    extent = 2;
    centre = (size.y * scale) / 2;
    angle = front = time = 0;
    key = category = 'local';
    history.replaceState(null, '', location.pathname);
    wheels = [];
    people.visible = cars.visible = waiting = false;
    tabs.forEach((b) => b.setAttribute('aria-pressed', 'false'));
    $('#notice').textContent = '';
    $('#category').textContent = 'LOCAL PREVIEW';
    $('h1').textContent = file.name.slice(0, -4).slice(0, 32);
    model.replaceChildren(...asset.animations.map((c, i) => new Option(c.name || 'Clip ' + (i + 1), i)));
    $('#play').hidden = model.hidden = speed.hidden = !localMixer;
    localAction();
    setup();
  } catch {
    if (token === request) $('#notice').textContent = 'Open a self-contained GLB with embedded textures.';
  }
}
$('#open').onclick = () => $('#file').click();
$('#file').onchange = (event) => {
  inspect(event.target.files[0]);
  event.target.value = '';
};
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  inspect(e.dataTransfer.files[0]);
});
model.onchange = () => (category === 'local' ? localAction() : choose(category, model.value));
$('#play').onclick = () => {
  pause = !pause;
  $('#play').textContent = pause ? 'Play' : 'Pause';
};
$('#angle').onclick = () => {
  angle = (angle + 1) % 3;
  fit();
};
$('#reset').onclick = () => {
  angle = 0;
  time = 0;
  fit();
};
$('#light').onclick = () => {
  warm = !warm;
  sun.color.setHex(warm ? 0xffae70 : 0xfff1de);
  sun.position.y = extent * (warm ? 1.8 : 5);
  sky.intensity = warm ? 0.66 : 1.3;
  $('#light').textContent = warm ? 'Daylight' : 'Sunset';
};
window.addEventListener('resize', fit);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault();
    $('#play').click();
  }
});
function fromHash() {
  const hash = location.hash.slice(1);
  const tab = Object.keys(categories).find((t) => Object.hasOwn(categories[t], hash));
  choose(tab || 'Pedestrians', tab ? hash : 'leon');
}
window.addEventListener('hashchange', fromHash);
function countTriangles() {
  let count = 0;
  for (const group of [cars, people, subject])
    group.traverseVisible((o) => {
      if (o.isMesh)
        count +=
          ((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    });
  return count;
}
let dirty = true;
function invalidate() {
  dirty = true;
}
orbit.addEventListener('change', invalidate);
window.addEventListener('resize', invalidate);
$('#light').addEventListener('click', invalidate);
$('#reset').addEventListener('click', invalidate);
let last = performance.now();
let lastLabel = 0;
function tick(now) {
  const rate = Number(speed.value);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!pause) time += dt * (rate || (people.visible ? 1 : 0));
  localMixer?.setTime(time);
  WIND.value = time;
  let loaded = !waiting;
  for (const wheel of wheels) wheel.rotation.x = time * 3;
  if (people.visible) {
    crowdStart();
    loaded = drawAdult(
      {
        id: key === 'sam' ? 5 : 4,
        costume: costumes.indexOf(key),
        x: 0,
        z: 0,
        h: Math.PI / 2,
        v: rate ? 1.25 : 0,
        color: key === 'sam' ? 0x335561 : 0x7d3649,
      },
      0,
      time,
    );
    crowdEnd();
  } else if (cars.visible) {
    if (traffic) {
      if (key === 'bus' && TR.veh[0]) Object.assign(TR.veh[0], { st: 'stop', hazT: time % 16, v: 0 });
      traffic.vehSync(time, camera.position);
    } else loaded = false;
  }
  orbit.update();
  if (dirty || category !== 'Street props' || waiting) {
    renderer.render(scene, camera);
    dirty = false;
  }
  if (now - lastLabel > 200) {
    $('output').textContent = loaded ? countTriangles().toLocaleString('en') + ' triangles' : 'Loading…';
    lastLabel = now;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

fromHash();
