import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import { MAP } from '../core/map.js';
import { heightAt } from '../core/levels.js';
import { SIM } from '../core/state.js';
import { EX } from '../sim/examiner.js';
import { CAR, P } from '../sim/player.js';
import { TYRE } from '../sim/kerb.js';
import { junctionHeight, roadProfiles } from './road-height.js';

const steps = 32;
const half = TYRE.side + 0.18;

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

export function makeLaneGuide(scene, renderer = null) {
  const geo = new BufferGeometry();
  const pos = new BufferAttribute(new Float32Array((steps + 1) * 6), 3).setUsage(DynamicDrawUsage);
  const uv = new BufferAttribute(new Float32Array((steps + 1) * 4), 2);
  const idx = [];
  for (let i = 0; i <= steps; i++) {
    const j = 2 * i;
    uv.setXY(j, -half, i / steps);
    uv.setXY(j + 1, half, i / steps);
    if (i < steps) idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
  }
  geo.setIndex(idx);
  geo.setAttribute('position', pos);
  geo.setAttribute('uv', uv);
  const native = renderer?.backend?.isWebGPUBackend;
  const opacity = native ? renderer.cockpitNodes.uniform(0) : { value: 0 };
  const mat = native
    ? renderer.cockpitNodes.tyreMaterial(TYRE.side, opacity)
    : new ShaderMaterial({
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
        toneMapped: false,
        uniforms: { track: { value: TYRE.side }, opacity },
        vertexShader: `varying vec2 path;
      void main(){path=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 path;
      uniform float track, opacity;
      void main(){
        float inset=track-abs(path.x);
        float d=abs(inset);
        float aa=clamp(fwidth(path.x),.006,.095);
        float ink=1.-smoothstep(.021,.021+aa,d);
        float rim=1.-smoothstep(.045,.045+aa,d);
        float fade=smoothstep(.04,.2,path.y)*(1.-smoothstep(.57,1.,path.y));
        float fill=smoothstep(-aa,aa,inset)*mix(.30,.19,smoothstep(0.,track,inset));
        float edge=.46*rim+.54*ink;
        vec3 paper=vec3(.67,1.,.86);
        vec3 color=mix(paper,mix(vec3(.016),paper,ink),rim);
        gl_FragColor=vec4(color,opacity*fade*max(fill,edge));
        #include <colorspace_fragment>
      }`,
      });
  mat.forceSinglePass = true;
  const mesh = new Mesh(geo, mat);
  mesh.name = 'practiceTyres';
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  let lastTime = -Infinity;
  let curvature = 0;
  return (drive) => {
    mesh.visible = false;
    const enabled = SIM.mode === 'exam' ? SIM.opt.examTyrePaths === true : SIM.help && SIM.opt.laneGuide;
    if (!drive || !enabled || EX.crash || P.gear === 'R' || P.sv < 0) {
      lastTime = -Infinity;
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
    const bend = Math.min(1, Math.abs(curvature) * 24);
    const cruising = Math.min(1, P.v / 25);
    const straight = 0.39 - 0.15 * cruising;
    opacity.value = straight + (0.65 - straight) * bend;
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
