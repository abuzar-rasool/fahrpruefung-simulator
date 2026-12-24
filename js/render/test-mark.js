import { DoubleSide, ShaderMaterial } from 'three';
import { MAP } from '../core/map.js';
import { heightAt } from '../core/levels.js';
import { SIM } from '../core/state.js';
import { clamp, hyp } from '../core/util.js';
import { drivesFreely, testStarts } from '../sim/place-spots.js';
import { P } from '../sim/player.js';
import { stripMesh } from './lane-guide.js';
import { roadProfiles } from './road-height.js';

const POOL = { steps: 16, half: 1.7, along: 4.2, lift: 0.045 };
const LIGHT = { day: 0.42, full: 70, gone: 110 };
const DARK = { webgpu: 0.15, webgl: 0.34 };

function poolMaterial(opacity) {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: { opacity },
    vertexShader: `varying vec2 path;
      void main(){path=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 path;
      uniform float opacity;
      void main(){
        float across=path.y*2.-1.;
        float soft=max(0.,1.-path.x*path.x-across*across);
        gl_FragColor=vec4(vec3(.8,.9,1.),opacity*soft*soft);
        #include <colorspace_fragment>
      }`,
  });
}

function layOn(pos, { road, s, side }) {
  const profile = roadProfiles(MAP)?.get(road);
  for (let i = 0; i <= POOL.steps; i++) {
    const at = clamp(s + POOL.along * (2 * (i / POOL.steps) - 1), 0, road.poly.len);
    const q = road.poly.at(at);
    const y = POOL.lift + (profile ? heightAt(profile, at) : 0);
    for (const [k, off] of [side - POOL.half, side + POOL.half].entries())
      pos.setXYZ(2 * i + k, q.x - q.dz * off, y, q.z + q.dx * off);
  }
  pos.needsUpdate = true;
}

export function makeTestMark(scene, renderer = null) {
  const native = renderer?.backend?.isWebGPUBackend;
  const opacity = native ? renderer.cockpitNodes.uniform(0) : { value: 0 };
  const mat = native ? renderer.cockpitNodes.poolMaterial(opacity) : poolMaterial(opacity);
  const { mesh, pos } = stripMesh(POOL.steps, 1, mat, 'testMark', 0);
  scene.add(mesh);
  const dark = native ? DARK.webgpu : DARK.webgl;
  let laid = null;
  const away = (start) => hyp(start.x - P.x, start.z - P.z);
  return (drive) => {
    const near = drive && drivesFreely() ? testStarts().find((start) => away(start) < LIGHT.gone) : null;
    mesh.visible = !!near;
    if (!near) return;
    if (near !== laid) layOn(pos, (laid = near));
    const fade = clamp((LIGHT.gone - away(near)) / (LIGHT.gone - LIGHT.full), 0, 1);
    opacity.value = fade * (SIM.env?.dark ? dark : LIGHT.day);
  };
}
