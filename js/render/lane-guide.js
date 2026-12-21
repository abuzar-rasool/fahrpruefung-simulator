import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import { MAP } from '../core/map.js';
import { heightAt } from '../core/levels.js';
import { SIM } from '../core/state.js';
import { smooth01 } from '../core/util.js';
import { EX, connFor } from '../sim/examiner.js';
import { CAR, P } from '../sim/player.js';
import { TYRE } from '../sim/kerb.js';
import { junctionHeight, roadProfiles } from './road-height.js';

const steps = 32;
const reverseSteps = 20;
const half = TYRE.side + 0.18;
const REVERSE_TINT = 0.25;

export function tyrePaths(p, write, k = p.steeringCurvature) {
  if (p.gear === 'R' || p.sv < 0) return;
  const reach = Math.min(17 + p.v * 0.65, 26, 1.34 / Math.max(0.001, Math.abs(k)));
  const rx = p.x - Math.cos(p.h) * CAR.cRear;
  const rz = p.z - Math.sin(p.h) * CAR.cRear;
  for (let i = 0; i <= steps; i++) {
    const d = (i / steps) * reach;
    const turn = k * d;
    const chord = Math.abs(turn) < 1e-6 ? d : (2 * Math.sin(turn / 2)) / k;
    const dx = Math.cos(p.h + turn);
    const dz = Math.sin(p.h + turn);
    const x = rx + Math.cos(p.h + turn / 2) * chord + dx * CAR.L;
    const z = rz + Math.sin(p.h + turn / 2) * chord + dz * CAR.L;
    write(i, x, z, dx, dz);
  }
}

export function reverseTyrePaths(p, write, k = p.steeringCurvature) {
  if (p.gear !== 'R') return;
  const reach = Math.min(4.8, 1.1 / Math.max(0.001, Math.abs(k)));
  const rx = p.x - Math.cos(p.h) * CAR.cRear;
  const rz = p.z - Math.sin(p.h) * CAR.cRear;
  for (let i = 0; i <= reverseSteps; i++) {
    const d = -(i / reverseSteps) * reach;
    const turn = k * d;
    const chord = Math.abs(turn) < 1e-6 ? d : (2 * Math.sin(turn / 2)) / k;
    const dx = Math.cos(p.h + turn);
    const dz = Math.sin(p.h + turn);
    const x = rx + Math.cos(p.h + turn / 2) * chord;
    const z = rz + Math.sin(p.h + turn / 2) * chord;
    write(i, x, z, dx, dz);
  }
}

function guideCaution() {
  if (!SIM.help) return 0;
  const kerbWarn =
    EX.kerbGap != null && P.v > 0.5 && !EX.inBay && !(EX.task && EX.task.type === 'park')
      ? smooth01((0.38 - EX.kerbGap) / 0.24)
      : 0;
  let speedWarn = 0;
  if (!P.jx && P.apNode && P.e && EX.ab.zone == null && !EX.task && P.apDist < 60) {
    const step = EX.plan?.[0];
    const c = step?.node === P.apNode.id ? connFor(P.apNode, P.e, step.out, EX.plan[1]?.out) : P.apConn;
    if (c && Number.isFinite(c.vmax) && c.turn !== 'straight') {
      const needed = Math.max(22, Math.max(0, (P.v * P.v - c.vmax * c.vmax) / 4.2) + P.v * 0.85);
      if (P.apDist <= needed) speedWarn = smooth01((P.v - c.vmax - 0.6) / 2.2) * 0.85;
    }
  }
  return Math.max(kerbWarn, speedWarn);
}

function createStripMesh(count, renderer, name, layer) {
  const geo = new BufferGeometry();
  const pos = new BufferAttribute(new Float32Array((count + 1) * 6), 3).setUsage(DynamicDrawUsage);
  const uv = new BufferAttribute(new Float32Array((count + 1) * 4), 2);
  const idx = [];
  for (let i = 0; i <= count; i++) {
    const j = 2 * i;
    uv.setXY(j, -half, i / count);
    uv.setXY(j + 1, half, i / count);
    if (i < count) idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
  }
  geo.setIndex(idx);
  geo.setAttribute('position', pos);
  geo.setAttribute('uv', uv);
  const native = renderer?.backend?.isWebGPUBackend;
  const opacity = native ? renderer.cockpitNodes.uniform(0) : { value: 0 };
  const caution = native ? renderer.cockpitNodes.uniform(0) : { value: 0 };
  const mat = native
    ? renderer.cockpitNodes.tyreMaterial(TYRE.side, opacity, caution)
    : new ShaderMaterial({
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
        toneMapped: false,
        uniforms: { track: { value: TYRE.side }, opacity, caution },
        vertexShader: `varying vec2 path;
      void main(){path=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 path;
      uniform float track, opacity, caution;
      void main(){
        float inset=track-abs(path.x);
        float d=abs(inset);
        float aa=clamp(fwidth(path.x),.006,.095);
        float ink=1.-smoothstep(.021,.021+aa,d);
        float rim=1.-smoothstep(.045,.045+aa,d);
        float fade=smoothstep(.04,.2,path.y)*(1.-smoothstep(.57,1.,path.y));
        float fill=smoothstep(-aa,aa,inset)*mix(.30,.19,smoothstep(0.,track,inset));
        float edge=.46*rim+.54*ink;
        vec3 paper=mix(vec3(.67,1.,.86),vec3(1.,.72,.28),caution);
        vec3 color=mix(paper,mix(vec3(.016),paper,ink),rim);
        gl_FragColor=vec4(color,opacity*fade*max(fill,edge));
        #include <colorspace_fragment>
      }`,
      });
  mat.forceSinglePass = true;
  const mesh = new Mesh(geo, mat);
  mesh.name = name;
  mesh.layers.set(layer);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, pos, opacity, caution };
}

export function makeLaneGuide(scene, renderer = null) {
  const { mesh, pos, opacity, caution } = createStripMesh(steps, renderer, 'practiceTyres', 1);
  scene.add(mesh);
  let lastTime = -Infinity;
  let curvature = 0;
  let warn = 0;
  return (drive) => {
    mesh.visible = false;
    const enabled = SIM.mode === 'exam' ? SIM.opt.examTyrePaths === true : SIM.help && SIM.opt.laneGuide;
    if (!drive || !enabled || EX.crash || P.gear === 'R' || P.sv < 0) {
      lastTime = -Infinity;
      warn = 0;
      caution.value = 0;
      return;
    }
    const dt = EX.t - lastTime;
    lastTime = EX.t;
    const target = P.steeringCurvature;
    const assisted = SIM.opt.steer === 'keys' && SIM.opt.keyAssist === 'full' && !P.steerDir && P.v > 1;
    if (assisted && dt >= 0 && dt < 0.25) {
      const tau = Math.abs(target) < 0.015 && Math.abs(curvature) < 0.015 ? 0.12 : 0.045;
      curvature += (target - curvature) * -Math.expm1(-dt / tau);
    } else curvature = target;
    const warnTarget = guideCaution();
    if (dt >= 0 && dt < 0.25) warn += (warnTarget - warn) * -Math.expm1(-dt / 0.14);
    else warn = warnTarget;
    caution.value = warn;
    const bend = Math.min(1, Math.abs(curvature) * 24);
    const cruising = Math.min(1, P.v / 25);
    const straight = 0.39 - 0.15 * cruising;
    opacity.value = Math.min(0.75, straight + (0.65 - straight) * bend + warn * 0.14);
    const profiles = roadProfiles(MAP);
    const edge = P.e;
    const profile = profiles?.get(edge);
    const arms = P.jx?.node?.arms;
    tyrePaths(
      P,
      (i, x, z, dx, dz) => {
        const y =
          0.043 +
          (arms && profiles
            ? junctionHeight(arms, profiles, x, z)
            : profile
              ? heightAt(profile, edge.poly.project(x, z).s)
              : 0);
        pos.setXYZ(2 * i, x + dz * half, y, z - dx * half);
        pos.setXYZ(2 * i + 1, x - dz * half, y, z + dx * half);
        mesh.visible = true;
      },
      curvature,
    );
    if (mesh.visible) pos.needsUpdate = true;
  };
}

export function makeReverseGuide(scene, renderer = null) {
  const { mesh, pos, opacity, caution } = createStripMesh(reverseSteps, renderer, 'reverseTyres', 0);
  scene.add(mesh);
  return (drive) => {
    mesh.visible = false;
    const enabled = SIM.mode === 'exam' ? SIM.opt.examTyrePaths === true : SIM.help && SIM.opt.laneGuide;
    if (!drive || !enabled || EX.crash || P.gear !== 'R') return;
    caution.value = REVERSE_TINT;
    opacity.value = 0.56;
    const profiles = roadProfiles(MAP);
    const edge = P.e;
    const profile = profiles?.get(edge);
    const arms = P.jx?.node?.arms;
    reverseTyrePaths(
      P,
      (i, x, z, dx, dz) => {
        const y =
          0.045 +
          (arms && profiles
            ? junctionHeight(arms, profiles, x, z)
            : profile
              ? heightAt(profile, edge.poly.project(x, z).s)
              : 0);
        pos.setXYZ(2 * i, x + dz * half, y, z - dx * half);
        pos.setXYZ(2 * i + 1, x - dz * half, y, z + dx * half);
        mesh.visible = true;
      },
      P.steeringCurvature,
    );
    if (mesh.visible) pos.needsUpdate = true;
  };
}
