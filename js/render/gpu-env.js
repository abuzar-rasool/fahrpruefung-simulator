import { NodeMaterial, BackSide, DoubleSide, AdditiveBlending, CustomBlending, OneFactor, Vector3 } from 'three/webgpu';
import {
  attribute,
  float,
  output,
  positionView,
  reference,
  renderGroup,
  positionGeometry,
  cameraProjectionMatrix,
  cameraViewMatrix,
  uniform,
  texture,
  varying,
  uv,
  vec2,
  vec3,
  vec4,
  wgslFn,
  smoothstep,
  sin,
  fract,
  atan,
  asin,
  normalize,
  abs,
  dot,
  length,
  mix,
  exp,
  max,
  clamp,
} from 'three/tsl';
import { untoned } from './gpu-tone.js';
import { untone } from './tone.js';
export { PMREMGenerator } from 'three/webgpu';

function material(u, opts = {}) {
  const m = new NodeMaterial();
  m.depthWrite = false;
  m.fog = false;
  m.uniforms = u;
  Object.assign(m, opts);
  return m;
}
function bind(u) {
  return Object.fromEntries(
    Object.entries(u)
      .filter(([k]) => k !== 'skyMap')
      .map(([k, v]) => [k, uniform(v.value).onObjectUpdate(() => v.value)]),
  );
}
const skyColor = wgslFn(`
fn skyColor(st:vec2f,zen:vec3f,hor:vec3f,sunDir:vec3f,glow:vec3f,cloudC:vec3f,cloudS:vec3f,disk:f32,moon:f32,cloud:f32,cover:f32)->vec4f {
  let az=(st.x-0.5)*6.2831853;
  let el=st.y*1.5707963;
  let n=vec3f(cos(el)*cos(az),sin(el),cos(el)*sin(az));
  let h=max(n.y,0.);
  let s=max(dot(n,sunDir),0.);
  let air=1./(h+.08);
  var c=mix(zen,hor,(1.-exp(-.22*(air-.926)))/.9216);
  c+=glow*((pow(s,6.)*.45+pow(s,2.)*.12)*(1.-h*.75)+pow(s,160.)*.3);
  c+=vec3f(1.,.9,.72)*(pow(s,4000.)*2.+pow(s,900.)*.35)*disk;
  c+=(vec3f(.95,.96,1.)*smoothstep(.99955,.9997,s)*(.82+.18*skyNoise(n.xy*260.))+vec3f(.2,.26,.4)*pow(s,220.)*.6)*moon;
  var seen=1.;
  if(cover>0.){
    let p=n.xz/(h+.12)*1.5;
    let q=p+(skyFbm(p*.5+11.)-.5)*.9;
    let detail=skyFbm(q*7.+vec2f(5.2,1.1))-.5;
    let f=skyFbm(q)+detail*.26;
    let lo=1.-cover*1.05;
    let k=smoothstep(lo,lo+mix(.105,.5,cloud),f+.22);
    let lit=skyFbm(q+normalize(sunDir.xz+.0001)*.14);
    var sun=clamp(.5+(f-lit)*4.5+(skyFbm(q*3.1+5.)-.5)*.5,0.,1.)*(1.-.3*smoothstep(lo+.1,lo+.55,f+.22));
    sun=clamp(.25+.68*sun+.4*detail-.17*k,0.,1.);
    let cc=mix(cloudS,cloudC,sun)+glow*pow(s,12.)*.35*(1.-k*.6);
    let amount=k*smoothstep(0.,.14,n.y)*(.9+.1*cloud);
    c=mix(c,cc,amount);
    seen=1.-amount;
  }
  return vec4f(pow(max((c+.055)/1.055,vec3f(0.)),vec3f(2.4)),seen);
}
fn skyHash(p:vec2f)->f32{return fract(sin(dot(p,vec2f(127.1,311.7)))*43758.5453);}
fn skyNoise(p:vec2f)->f32{
 let i=floor(p);
 let t=fract(p);
 let f=t*t*(3.-2.*t);
 return mix(mix(skyHash(i),skyHash(i+vec2f(1.,0.)),f.x),mix(skyHash(i+vec2f(0.,1.)),skyHash(i+1.),f.x),f.y);
}
fn skyFbm(p:vec2f)->f32{
 var a=.5;
 var s=0.;
 var q=p;
 for(var i=0;i<5;i++){
  s+=a*skyNoise(q);
  q=mat2x2f(1.6,1.2,-1.2,1.6)*q+7.1;
  a*=.5;
 }
 return s;
}`);

export function skyBake(u) {
  const m = material(u, { depthTest: false });
  const b = bind(u);
  m.vertexNode = vec4(positionGeometry.xy, 0, 1);
  m.fragmentNode = skyColor(
    uv(),
    b.uZen,
    b.uHor,
    b.uSun,
    b.uGlow,
    b.uCloudC,
    b.uCloudS,
    b.uDisk,
    b.uMoon,
    b.uCloud,
    b.uCover,
  );
  return m;
}

export function sky(u) {
  const m = material(u, { side: BackSide });
  const b = bind(u);
  const n = normalize(positionGeometry);
  const drift = n.y.mul(smoothstep(0.65, 0.97, dot(n, b.uSun)).oneMinus());
  const wind = b.uWind;
  const a = fract(wind);
  const flow = vec3(0.17, 0, -0.072).mul(drift);
  const travel = vec3(0.025, 0, -0.012).mul(drift).mul(sin(wind));
  const sample = (phase) => {
    const d = normalize(n.sub(b.uPhoto.greaterThan(0).select(flow.mul(phase.sub(0.5)), travel)));
    return texture(
      u.skyMap.value,
      vec2(
        atan(d.z, d.x)
          .div(2 * Math.PI)
          .add(0.5)
          .add(b.uPhoto),
        u.skyMap.value.isRenderTargetTexture
          ? asin(clamp(d.y, 0, 1))
              .div(Math.PI / 2)
              .oneMinus()
          : asin(clamp(d.y, 0, 1)).div(Math.PI / 2),
      ),
    );
  };
  const col = mix(sample(a), sample(fract(wind.add(0.5))), smoothstep(0, 0.5, abs(a.sub(0.5))));
  const q = n.mul(190);
  const hash = fract(sin(dot(q.floor(), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
  const stars = hash.greaterThan(0.9962).select(
    smoothstep(0.05, 0.42, length(fract(q).sub(0.5)))
      .oneMinus()
      .mul(smoothstep(0.02, 0.3, n.y))
      .mul(b.uStars)
      .mul(col.a),
    0,
  );
  const fog = max(b.uFogK, smoothstep(0, 0.1, n.y).oneMinus().mul(0.85));
  const air = b.uFogC.pow(2.2);
  const seen = col.rgb.add(stars);
  m.outputNode = vec4(b.uPhoto.equal(0).select(mix(seen, untoned(air), fog), untoned(mix(seen, air, fog))), 1);
  return m;
}

export function airFog(fog, skyUniforms = null) {
  const shown = new Vector3();
  const colour = uniform(shown)
    .setGroup(renderGroup)
    .onRenderUpdate(({ renderer }) => {
      const { x, y, z } = untone(fog.color, renderer.toneMappingExposure, shown);
      shown.set(x ** (1 / 2.2), y ** (1 / 2.2), z ** (1 / 2.2));
    });
  const near = reference('near', 'float', fog).setGroup(renderGroup);
  const far = reference('far', 'float', fog).setGroup(renderGroup);
  const depth = positionView.z.negate();
  const plain = vec3(smoothstep(near, far, depth));
  const air = exp(
    max(depth.sub(near), 0)
      .div(far.sub(near))
      .mul(vec3(-1.1, -1.45, -1.95)),
  ).oneMinus();
  const clearAir = smoothstep(40, 110, near);
  const lift = float(1).div(max(positionView.y, 0).mul(0.01).add(1)).mul(0.3).add(0.7);
  const amount = mix(plain, max(air.mul(lift), plain), clearAir);
  let haze = colour;
  if (skyUniforms) {
    const sunInView = new Vector3(0, 1, 0);
    const sunDir = uniform(sunInView)
      .setGroup(renderGroup)
      .onRenderUpdate(({ camera }) =>
        sunInView.copy(skyUniforms.uSun.value).transformDirection(camera.matrixWorldInverse),
      );
    const sunGlow = uniform(skyUniforms.uGlow.value)
      .setGroup(renderGroup)
      .onRenderUpdate(() => skyUniforms.uGlow.value);
    const skyFog = uniform(skyUniforms.uFogK.value)
      .setGroup(renderGroup)
      .onRenderUpdate(() => skyUniforms.uFogK.value);
    const align = max(dot(positionView.normalize(), sunDir), 0);
    const a2 = align.mul(align);
    const a4 = a2.mul(a2);
    const a16 = a4.mul(a4).mul(a4).mul(a4);
    const mie = a4.mul(0.26).add(a16.mul(0.22)).mul(clearAir).mul(skyFog.oneMinus());
    haze = mix(colour, max(colour, sunGlow), mie.clamp(0, 0.48));
  }
  return vec4(mix(output.rgb.max(0).pow(1 / 2.2), haze, amount).pow(2.2), output.a);
}

export function hdr(t) {
  const b = { uRot: uniform(0), uK: uniform(1) };
  const m = material(b, { side: BackSide });
  const n = normalize(positionGeometry);
  const at = vec2(
    atan(n.z, n.x)
      .sub(b.uRot)
      .div(2 * Math.PI)
      .add(0.5),
    asin(clamp(n.y, -1, 1))
      .div(Math.PI)
      .add(0.5),
  );
  m.fragmentNode = vec4(texture(t, at).rgb.mul(b.uK), 1);
  return m;
}

export function pool(at, reach) {
  const m = material(
    {},
    { depthTest: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor },
  );
  const spot = attribute('lampAt', 'vec3');
  const delta = positionGeometry.xy.mul(reach);
  const origin = uniform(at);
  m.vertexNode = vec4(spot.xz.add(delta).sub(origin.xy).mul(origin.zw).mul(2).sub(1), 0, 1);
  const r2 = dot(delta, delta).add(spot.y.mul(spot.y));
  const r = r2.sqrt();
  const up = spot.y.div(r);
  const falloff = up
    .div(max(r2, 1))
    .mul(smoothstep(9, 30, r).oneMinus())
    .mul(smoothstep(0.02, 0.45, up));
  m.fragmentNode = vec4(attribute('lampLight', 'vec3').mul(falloff), 1);
  return m;
}
export function glow(u) {
  const m = material(u, { transparent: true, blending: AdditiveBlending });
  const b = bind(u);
  const mv = cameraViewMatrix.mul(vec4(attribute('iPos', 'vec3'), 1));
  const dist = mv.z.negate();
  const sz = attribute('iSize', 'float').mul(dist.mul(0.03).add(1));
  m.vertexNode = cameraProjectionMatrix.mul(mv.add(vec4(positionGeometry.xy.mul(sz), 0, 0)));
  const col = varying(attribute('iCol', 'vec3').mul(smoothstep(b.uFog.x, b.uFog.y, dist).mul(0.92).oneMinus()));
  const r = length(positionGeometry.xy);
  const edge = clamp(r.oneMinus(), 0, 1);
  const halo = exp(r.mul(-3.6)).mul(b.uHalo).mul(0.55).mul(edge.mul(edge));
  const core = exp(r.mul(r).mul(-18)).mul(1.1);
  m.outputNode = vec4(col.max(0).pow(2.2).mul(core.add(halo)).mul(b.uI), 1);
  return m;
}
export function rain(u) {
  const m = material(u, { transparent: true });
  const b = bind(u);
  const box = vec3(30, 20, 30);
  const fall = vec3(0.9, attribute('aSpd', 'float').mul(-9.5), 0.4);
  const rel = fract(positionGeometry.add(fall.mul(b.uT)).sub(b.uCam).div(box))
    .sub(0.5)
    .mul(box)
    .add(vec3(0, 4, 0));
  const p = rel.add(b.uCam);
  const d = p.sub(b.uHead.xyz);
  const fw = dot(d.xz, b.uHD);
  const lat = dot(d.xz, vec2(b.uHD.y.negate(), b.uHD.x)).div(max(0.5, fw));
  const light = varying(
    fw.greaterThan(0.5).select(
      smoothstep(0.1, 0.6, abs(lat))
        .oneMinus()
        .mul(smoothstep(0, 0.25, d.y.div(max(0.5, fw))).oneMinus())
        .mul(26)
        .div(dot(d, d).mul(0.05).add(6))
        .mul(b.uHead.w),
      0,
    ),
  );
  const dh = length(rel.xz);
  const a = varying(smoothstep(2, 3.2, dh).mul(smoothstep(10, 15, dh).oneMinus()));
  const along = varying(attribute('aEnd', 'float'));
  const end = p.add(fall.sub(b.uVel).mul(attribute('aEnd', 'float')).mul(0.026));
  const taper = along.mul(along.oneMinus()).mul(4);
  m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(end, 1));
  m.outputNode = vec4(b.uCol.mul(light.add(1)).pow(2.2), b.uA.mul(a).mul(taper).mul(0.78).mul(light.add(0.6).min(1)));
  return m;
}
const wetGlass = wgslFn(`
fn wetGlass(g:vec2f,wt:f32,idle:f32,rain:f32,amb:vec3f)->vec4f{
 var age=999.;
 var blade=0.;
 let phase=fract(wt/1.3);
 let th=.73*(1.-cos(6.2832*phase));
 for(var j=0;j<2;j++){
  let q=g-vec2f(select(-.58,.1,j==1),.035);
  let r0=select(.13,.12,j==1);
  let r1=select(.63,.57,j==1);
  let r=length(q);
  let a=atan2(q.y,q.x);
  if(r>r0&&r<r1&&a>0.&&a<1.46){
   let p1=acos(clamp(1.-2.*a/1.46,-1.,1.))/6.2832;
   let dt=min(fract(phase-p1),fract(phase+p1))*1.3;
   if(dt<=wt){age=min(age,dt+idle);}
  }
  let da=a-th+.02;
  let dl=r*abs(sin(da));
  if(cos(da)>0.){
   if(r>r0&&r<r1){blade=max(blade,1.-smoothstep(.006,.0085,dl));}
   if(r<r1*.72){blade=max(blade,1.-smoothstep(.003,.0045,abs(dl-.004)));}
  }
 }
 var col=vec3f(0.);
 var al=0.;
 if(rain>0.){
  for(var i=0;i<3;i++){
   let cs=select(select(.026,.013,i==1),.052,i==2);
   let offset=f32(i)*17.3;
   let id=floor(g/cs+offset);
   if(glassHash(id+3.3)>select(.4,.5,i==1)){continue;}
   let rn=vec2f(glassHash(id),fract(sin(dot(id,vec2f(269.5,183.3)))*43758.5453));
   let c=(id-offset+.28+.44*rn)*cs;
   let rad=cs*(.07+.15*glassHash(id+5.7))*select(1.,.7,i==2);
   let delay=glassHash(id+9.1)*select(select(4.,1.6,i==1),9.,i==2)/rain;
   if(age<delay){continue;}
   let n=(g-c)/rad*vec2f(1.,.86);
   let dd=length(n);
   if(dd>1.){continue;}
   let dc=amb*mix(1.4,.62,smoothstep(-.7,.7,n.y))*(1.-.4*smoothstep(.6,1.,dd))+vec3f(.9)*(1.-smoothstep(0.,.35,length(n-vec2f(-.3,.35))))*(.25+amb.g);
   let da=(1.-smoothstep(.7,1.,dd))*.55*smoothstep(0.,.25,age-delay);
   col=mix(col,dc,da);
   al=max(al,da);
  }
 }
 return vec4f(pow(mix(col,vec3f(.012),blade),vec3f(2.2)),max(al,blade));
}
fn glassHash(p:vec2f)->f32{return fract(sin(dot(p,vec2f(127.1,311.7)))*43758.5453);}
`);
export function screen(u) {
  const m = material(u, { transparent: true, side: DoubleSide });
  const b = bind(u);
  m.outputNode = wetGlass(uv(), b.uWt, b.uIdle, b.uRain, b.uAmb);
  return m;
}

export function vehicleGlare() {
  const m = material({}, { transparent: true, blending: AdditiveBlending });
  const view = cameraViewMatrix.mul(vec4(attribute('glareAt', 'vec3'), 1));
  m.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(2.1), 0, 0)));
  const r = length(positionGeometry.xy).mul(2);
  const energy = exp(r.mul(-5)).mul(smoothstep(0.72, 1, r).oneMinus());
  m.outputNode = vec4(attribute('glareColor', 'vec3').mul(energy), 1);
  return m;
}
