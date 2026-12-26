import { driveScreen, hasLivePicture, streetBar } from './drive-screen.js';
import { MAP } from '../core/map.js';
import * as THREE from 'three';
import './light.js';
import { TAU, clamp, kmh } from '../core/util.js';
import { SIM } from '../core/state.js';
import { TR } from '../sim/traffic.js';
import { EX } from '../sim/examiner.js';
import { bakeCabinAO, demisterVents, wheelControls, wheelHubRing, wheelLacing } from './cabin-detail.js';
import { MG } from './world.js';
import { CAR, P } from '../sim/player.js';
import { driverNow } from './motion.js';
import { tx } from '../ui/dom.js';

export function buildCockpit(car, renderer) {
  const g = new THREE.Group();
  car.add(g);
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const dark = M(0x1d1f22);
  const darker = M(0x121315);
  const paint = M(0x2c4d78);
  const liner = M(0x2b2d31);
  const seat = M(0x26282c);
  const box = (m, sx, sy, sz, x, y, z, rz) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    o.position.set(x, y, z);
    if (rz) o.rotation.z = rz;
    g.add(o);
    return o;
  };
  const beam = (m, a, b, t) => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const o = new THREE.Mesh(new THREE.BoxGeometry(t, va.distanceTo(vb), t), m);
    o.position.copy(va).add(vb).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    g.add(o);
  };
  const model = MG.cockpit;
  const part = (n) => (model ? model.getObjectByName(n) : null);
  if (!model) {
    box(paint, 1.3, 0.05, 1.72, 2.86, 0.84, 0, -0.08);
    box(dark, 0.62, 0.3, 1.7, 2.0, 0.8, 0);
    box(darker, 0.5, 0.04, 1.7, 2.06, 0.965, 0);
    box(darker, 0.2, 0.1, 0.44, 1.86, 0.98, -0.37);
    box(dark, 0.3, 0.2, 0.26, 1.72, 0.72, 0.0);
    for (const s of [-1, 1]) {
      beam(dark, [2.22, 0.95, s * 0.8], [1.56, 1.5, s * 0.67], 0.075);
      beam(dark, [0.92, 0.97, s * 0.85], [0.88, 1.49, s * 0.72], 0.1);
      beam(dark, [-0.42, 0.97, s * 0.84], [-0.08, 1.49, s * 0.68], 0.16);
      box(dark, 3.0, 0.62, 0.07, 0.75, 0.66, s * 0.87);
      box(dark, 2.3, 0.05, 0.06, 0.6, 1.49, s * 0.7);
    }
    box(liner, 2.55, 0.03, 1.42, 0.4, 1.515, 0);
    box(dark, 0.1, 0.07, 1.36, 1.6, 1.48, 0);
    box(dark, 0.12, 0.07, 1.34, -0.1, 1.49, 0);
    box(dark, 0.5, 0.62, 1.66, -0.62, 0.66, 0);
    box(seat, 0.13, 0.62, 0.48, 0.97, 0.93, 0.37);
    box(seat, 0.1, 0.2, 0.26, 0.95, 1.36, 0.37);
    box(seat, 0.14, 0.52, 1.36, -0.14, 0.9, 0);
    box(dark, 2.9, 0.06, 1.7, 0.75, 0.36, 0);
  }
  const tilt = new THREE.Group();
  tilt.position.set(1.7, 0.93, -0.37);
  tilt.rotation.z = -0.5;
  g.add(tilt);
  const yawG = new THREE.Group();
  yawG.rotation.y = -Math.PI / 2;
  tilt.add(yawG);
  const spin = new THREE.Group();
  yawG.add(spin);
  let hands = null;
  let stalk = null;
  let hbrake = null;
  let body = null;
  if (model) {
    model.traverse((o) => {
      if (o.isMesh) {
        o.receiveShadow = !o.material.transparent;
        o.castShadow = /^(Liner|Pillar)$/.test(o.material.name);
      }
    });
    bakeCabinAO(model);
    g.add(model, demisterVents());
    const w = part('Wheel');
    if (w) spin.add(w, wheelLacing(), wheelControls(), wheelHubRing());
    const col = part('Column');
    if (col) yawG.add(col);
    const hm = part('Hands');
    if (hm) {
      hm.traverse((o) => {
        if (o.isMesh && o.material && /skin/i.test(o.material.name || '')) {
          o.material = o.material.clone();
          o.material.color.setHex(0x202328);
          o.material.roughness = 0.78;
          o.material.metalness = 0.04;
        }
      });
      hands = new THREE.Group();
      yawG.add(hands);
      hands.add(hm);
    }
    stalk = part('IndPivot');
    if (stalk) yawG.add(stalk);
    hbrake = part('HbPivot');
    body = part('Body');
  } else {
    const rim = M(0x0c0c0d);
    spin.add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.017, 10, 40), rim));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 20), dark);
    hub.rotation.x = Math.PI / 2;
    spin.add(hub);
    for (const a of [0, Math.PI, -Math.PI / 2]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.018), dark);
      s.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0);
      s.rotation.z = a;
      spin.add(s);
    }
    const mk = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.02, 0.036), M(0xb8b8b8));
    mk.position.set(0, 0.18, 0);
    spin.add(mk);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10), darker);
    col.rotation.x = Math.PI / 2;
    col.position.z = -0.15;
    yawG.add(col);
  }

  const eye = new THREE.Vector3(...CAR.eye);
  const mirrors = [];
  const outline = (w, h, kind, outer) => {
    const s = new THREE.Shape();
    const q = (x, y) => new THREE.Vector2(((x * w) / 2) * outer, (y * h) / 2);
    if (kind === 'door') {
      const pts = [
        q(-1, 0.86),
        q(-0.2, 0.97),
        q(0.62, 1),
        q(0.93, 0.78),
        q(1, 0.2),
        q(0.93, -0.5),
        q(0.68, -0.92),
        q(0.1, -1),
        q(-0.62, -0.8),
        q(-0.96, -0.45),
        q(-1, 0.2),
      ];
      s.moveTo(pts[0].x, pts[0].y);
      s.splineThru(pts.slice(1).concat([pts[0]]));
    } else {
      const r = h * 0.48;
      const x0 = w / 2 - r;
      s.moveTo(-x0, h / 2);
      s.lineTo(x0, h / 2);
      s.quadraticCurveTo(w / 2, h / 2, w / 2, 0);
      s.quadraticCurveTo(w / 2, -h / 2, x0 - r * 0.4, (-h / 2) * 0.96);
      s.lineTo(-x0 + r * 0.4, (-h / 2) * 0.96);
      s.quadraticCurveTo(-w / 2, -h / 2, -w / 2, 0);
      s.quadraticCurveTo(-w / 2, h / 2, -x0, h / 2);
    }
    return s;
  };
  const shapeGeo = (shape, flip) => {
    const geo = new THREE.ShapeGeometry(shape, 24);
    geo.computeBoundingBox();
    const b = geo.boundingBox;
    const uv = geo.attributes.uv;
    const pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) {
      const u = (pos.getX(i) - b.min.x) / (b.max.x - b.min.x);
      uv.setXY(i, flip ? 1 - u : u, (pos.getY(i) - b.min.y) / (b.max.y - b.min.y));
    }
    return geo;
  };
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.55 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2c4d78, roughness: 0.32, metalness: 0.35 });
  const mirror = (w, h, at, yaw, fov, rw, rh, kind, outer) => {
    const native = renderer?.backend?.isWebGPUBackend;
    const lowEnd = !!renderer?.userData?.lowEnd;
    const Target = native ? THREE.RenderTarget : THREE.WebGLRenderTarget;
    const rt = new Target(lowEnd ? Math.round(rw / 2) : rw, lowEnd ? Math.round(rh / 2) : rh, {
      type:
        !lowEnd &&
        (native ||
          renderer.extensions.has('EXT_color_buffer_float') ||
          renderer.extensions.has('EXT_color_buffer_half_float'))
          ? THREE.HalfFloatType
          : THREE.UnsignedByteType,
      generateMipmaps: !native && !lowEnd,
      minFilter: native || lowEnd ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter,
    });
    const cam = new THREE.PerspectiveCamera(fov, w / h, 0.3, lowEnd ? 260 : 420);
    cam.position.copy(at);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = Math.PI / 2 + yaw;
    cam.rotation.x = -0.03;
    car.add(cam);
    const dir = eye.clone().sub(at).normalize();
    const mm = native
      ? renderer.cockpitNodes.mirrorGlass(rt.texture)
      : new THREE.ShaderMaterial({
          uniforms: { map: { value: rt.texture } },
          vertexShader:
            'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader:
            'uniform sampler2D map; varying vec2 vUv; void main(){ vec3 c = texture2D(map, vUv).rgb; vec2 edge = smoothstep(vec2(0.0), vec2(0.08), min(vUv, 1.0 - vUv)); c *= vec3(0.89, 0.92, 0.93) * mix(0.92, 1.0, edge.x * edge.y); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
        });
    mm.userData.rt = true;
    const pl = new THREE.Mesh(shapeGeo(outline(w, h, kind, outer), true), mm);
    pl.position.copy(at).addScaledVector(dir, 0.006);
    g.add(pl);
    pl.lookAt(eye);
    const hs = new THREE.Group();
    hs.position.copy(at);
    g.add(hs);
    hs.lookAt(eye);
    const rim = 0.006;
    const deep = kind === 'door' ? 0.07 : 0.026;
    const bt = deep * 0.4;
    const ring = new THREE.ExtrudeGeometry(outline(w + rim * 2, h + rim * 2, kind, outer), {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 20,
    });
    ring.translate(0, 0, -0.014);
    hs.add(new THREE.Mesh(ring, housingMat));
    const shell = new THREE.ExtrudeGeometry(outline(w + rim * 2, h + rim * 2, kind, outer), {
      depth: deep,
      bevelEnabled: true,
      bevelThickness: bt,
      bevelSize: 0.005,
      bevelSegments: 4,
      curveSegments: 20,
    });
    shell.translate(0, 0, -deep - bt - 0.006);
    hs.add(new THREE.Mesh(shell, kind === 'door' ? capMat : housingMat));
    if (kind !== 'door') {
      const oc = document.createElement('canvas');
      oc.width = 512;
      oc.height = 132;
      const x = oc.getContext('2d');
      const W = 512;
      const H = 132;
      x.filter = 'blur(3px)';
      x.fillStyle = '#7d7a74';
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(W, 0);
      x.lineTo(W, H);
      x.lineTo(W - 34, H);
      x.quadraticCurveTo(W - 44, 30, W - 70, 14);
      x.lineTo(70, 14);
      x.quadraticCurveTo(44, 30, 34, H);
      x.lineTo(0, H);
      x.closePath();
      x.fill();
      x.fillStyle = '#2b2c2f';
      x.fillRect(0, H - 16, W, 16);
      for (const cx of [W * 0.2, W * 0.8]) {
        x.beginPath();
        x.ellipse(cx, H + 6, 58, 40, 0, Math.PI, 0);
        x.fill();
      }
      const ot = new THREE.CanvasTexture(oc);
      const ov = new THREE.Mesh(
        pl.geometry,
        new THREE.MeshBasicMaterial({ map: ot, transparent: true, depthWrite: false }),
      );
      ov.position.z = 0.0006;
      pl.add(ov);
    }
    const bounds = new THREE.Sphere(at, Math.hypot(w, h) / 2 + 0.01);
    mirrors.push({
      rt,
      cam,
      pl,
      hs,
      at,
      yaw,
      mm,
      bounds,
      inView: false,
      key: ['mirror', 'mirrorL', 'mirrorR'][mirrors.length],
    });
  };
  const anchor = (n, d) => {
    const o = part(n);
    return o ? o.position.clone() : new THREE.Vector3(...d);
  };
  mirror(0.25, 0.064, anchor('MirrorI', [1.83, 1.43, 0]), 0, 12.5, 768, 192, 'inside', 1);
  mirror(0.185, 0.115, anchor('MirrorL', [2.0, 1.03, -0.99]), -0.16, 15, 512, 256, 'door', -1);
  mirror(0.185, 0.115, anchor('MirrorR', [2.0, 1.03, 0.99]), 0.16, 15, 512, 256, 'door', 1);
  if (!model) {
    box(dark, 0.05, 0.05, 0.1, 2.02, 1.0, -0.92);
    box(dark, 0.05, 0.05, 0.1, 2.02, 1.0, 0.92);
    box(dark, 0.03, 0.06, 0.03, 1.8, 1.49, 0);
  }
  const dc = document.createElement('canvas');
  dc.width = 1024;
  dc.height = 384;
  const dtex = new THREE.CanvasTexture(dc);
  dtex.anisotropy = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const sc = document.createElement('canvas');
  sc.width = MAP.info?.city ? 512 : 1024;
  sc.height = MAP.info?.city ? 296 : 592;
  const stex = new THREE.CanvasTexture(sc);
  stex.anisotropy = dtex.anisotropy;
  const clusterM = new THREE.MeshBasicMaterial({ map: dtex });
  const screenM = new THREE.MeshBasicMaterial({ map: stex });
  const cl = part('ClusterScreen');
  const cs = part('CenterScreen');
  if (cl) {
    cl.material = clusterM;
    dtex.flipY = false;
  } else {
    const dpl = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.135), clusterM);
    dpl.position.set(1.735, 0.99, -0.37);
    g.add(dpl);
    dpl.lookAt(eye);
  }
  if (cs) {
    cs.material = screenM;
    stex.flipY = false;
  }
  g.traverse((o) => o.layers.set(1));
  if (body) body.traverse((o) => o.layers.set(0));
  let last = performance.now();
  let stalkA = 0;
  let hbA = 0;
  let handA = 0;
  const scene = car.parent;
  const prev = scene && scene.onBeforeRender;
  const tick = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    if (dt <= 0) return;
    last = now;
    if (hands) hands.visible = !!(SIM.opt && SIM.opt.hands);
    if (hands && hands.visible) {
      const limit = 0.56;
      const w = -(driverNow().wheel || 0);
      const t = limit * Math.tanh(w / limit);
      handA += (t - handA) * (1 - Math.exp(-dt / 0.055));
      hands.rotation.z = handA;
      hands.updateMatrixWorld(true);
    }
    if (stalk) {
      stalkA += ((P.ind > 0 ? -0.15 : P.ind < 0 ? 0.15 : 0) - stalkA) * Math.min(1, dt * 18);
      stalk.rotation.z = stalkA;
      stalk.updateMatrixWorld(true);
    }
    if (hbrake) {
      hbA += ((P.hand ? 0.3 : 0) - hbA) * Math.min(1, dt * 14);
      hbrake.rotation.z = hbA;
      hbrake.updateMatrixWorld(true);
    }
  };
  if (scene)
    scene.onBeforeRender = function () {
      if (prev) prev.apply(this, arguments);
      tick();
    };
  return {
    group: g,
    spin,
    mirrors,
    dash: { ctx: dc.getContext('2d'), tex: dtex, sctx: sc.getContext('2d'), stex, bg: null, t: 0 },
  };
}

export function dashDraw(dash, blink) {
  const W = 1024;
  const H = 384;
  const g = dash.ctx;
  const A0 = Math.PI * 0.75;
  const SW = Math.PI * 1.5;
  const R = 150;
  const CY = 196;
  const CL = 196;
  const CR = W - 196;
  const ang = (f) => A0 + clamp(f, 0, 1) * SW;
  if (!dash.bg) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const b = c.getContext('2d');
    dash.bg = c;
    const grd = b.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0b0d10');
    grd.addColorStop(1, '#040506');
    b.fillStyle = grd;
    b.fillRect(0, 0, W, H);
    b.textAlign = 'center';
    b.textBaseline = 'middle';
    const face = (cx, max, major, minor, label, red, unit) => {
      const rg = b.createRadialGradient(cx, CY, 20, cx, CY, R + 14);
      rg.addColorStop(0, '#15191e');
      rg.addColorStop(0.85, '#0c0e11');
      rg.addColorStop(1, '#050607');
      b.fillStyle = rg;
      b.beginPath();
      b.arc(cx, CY, R + 14, 0, TAU);
      b.fill();
      b.lineWidth = 2;
      b.strokeStyle = '#2c333b';
      b.beginPath();
      b.arc(cx, CY, R + 12, 0, TAU);
      b.stroke();
      b.lineWidth = 3;
      b.strokeStyle = '#59636e';
      b.beginPath();
      b.arc(cx, CY, R, A0, A0 + SW);
      b.stroke();
      if (red) {
        b.lineWidth = 7;
        b.strokeStyle = '#c0182a';
        b.beginPath();
        b.arc(cx, CY, R - 4, ang(red / max), A0 + SW);
        b.stroke();
      }
      for (let v = 0; v <= max + 1e-6; v += minor) {
        const a = ang(v / max);
        const big = Math.abs(v / major - Math.round(v / major)) < 1e-6;
        const r1 = big ? R - 20 : R - 10;
        b.strokeStyle = red && v >= red ? '#ff4050' : big ? '#e8ecf0' : '#8c96a0';
        b.lineWidth = big ? 4 : 2;
        b.beginPath();
        b.moveTo(cx + Math.cos(a) * R, CY + Math.sin(a) * R);
        b.lineTo(cx + Math.cos(a) * r1, CY + Math.sin(a) * r1);
        b.stroke();
        if (big) {
          b.fillStyle = red && v >= red ? '#ff5060' : '#e8ecf0';
          b.font = '600 26px Arial';
          b.fillText(String(label(v)), cx + Math.cos(a) * (R - 44), CY + Math.sin(a) * (R - 44));
        }
      }
      b.fillStyle = '#8c96a0';
      b.font = '15px Arial';
      b.fillText(unit, cx, CY + 58);
    };
    face(CL, 7000, 1000, 250, (v) => v / 1000, 6000, '1/min x1000');
    face(CR, 240, 20, 10, (v) => (v % 40 === 0 ? String(v) : ''), 0, 'km/h');
    for (const { cx, s1, s2 } of [
      { cx: CL, s1: 'C', s2: 'H' },
      { cx: CR, s1: 'E', s2: 'F' },
    ]) {
      b.lineWidth = 3;
      b.strokeStyle = '#3a434c';
      b.beginPath();
      b.arc(cx, CY + 100, 46, Math.PI * 1.2, Math.PI * 1.8);
      b.stroke();
      b.fillStyle = '#6c7680';
      b.font = '13px Arial';
      b.fillText(s1, cx - 44, CY + 70);
      b.fillText(s2, cx + 44, CY + 70);
    }
    b.fillStyle = '#6c7680';
    b.font = '15px Arial';
    b.fillText('⛽', CR, CY + 82);
    b.fillText('🌡', CL, CY + 82);
    b.strokeStyle = '#1c2228';
    b.lineWidth = 2;
    b.strokeRect(372, 60, 280, 270);
  }
  g.drawImage(dash.bg, 0, 0);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const needle = (cx, f) => {
    const a = ang(f);
    g.save();
    g.shadowColor = 'rgba(255,70,40,0.9)';
    g.shadowBlur = 12;
    g.strokeStyle = '#ff4a26';
    g.lineCap = 'round';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(cx - Math.cos(a) * 18, CY - Math.sin(a) * 18);
    g.lineTo(cx + Math.cos(a) * (R - 6), CY + Math.sin(a) * (R - 6));
    g.stroke();
    g.restore();
    g.fillStyle = '#1d2228';
    g.beginPath();
    g.arc(cx, CY, 17, 0, TAU);
    g.fill();
    g.strokeStyle = '#3d4650';
    g.lineWidth = 2;
    g.stroke();
  };
  const small = (cx, f, warn) => {
    const a = Math.PI * 1.2 + clamp(f, 0, 1) * Math.PI * 0.6;
    g.strokeStyle = warn ? '#ff4050' : '#e8ecf0';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 34, CY + 100 + Math.sin(a) * 34);
    g.lineTo(cx + Math.cos(a) * 50, CY + 100 + Math.sin(a) * 50);
    g.stroke();
  };
  const spd = kmh(P.v || 0);
  needle(CL, (P.rpm ?? 850) / 7000);
  needle(CR, spd / 240);
  small(CL, Math.min(0.5, 0.15 + (TR.time || 0) / 400));
  small(CR, 0.72);
  g.fillStyle = '#f4f6f8';
  g.font = 'bold 92px Arial';
  g.fillText(String(Math.round(spd)), W / 2, 160);
  g.font = '20px Arial';
  g.fillStyle = '#8c96a0';
  g.fillText('km/h', W / 2, 214);
  const gear = P.gear === 'D' ? 'D' + (P.gearNo || 1) : P.gear;
  g.font = 'bold 34px Arial';
  g.fillStyle = P.gear === 'R' ? '#ffffff' : '#2fd0ff';
  g.fillText(gear, W / 2, 270);
  g.font = '18px Arial';
  g.fillStyle = '#6c7680';
  for (const [i, s] of ['P', 'R', 'N', 'D'].entries()) {
    g.fillStyle = s === P.gear || (s === 'P' && P.hand && P.v < 0.1 && P.gear === 'N') ? '#e8ecf0' : '#4a535c';
    g.fillText(s, W / 2 - 54 + i * 36, 306);
  }
  const clock = simClock();
  g.fillStyle = '#9aa4ae';
  g.font = '19px Arial';
  g.fillText(clock.hm + '    ' + clock.temp, W / 2, 82);
  const aids = SIM.help !== false;
  const lim = aids && isFinite(EX.limitNow) ? EX.limitNow : 0;
  if (lim) {
    const x = W / 2 + 112;
    const y = 128;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x, y, 27, 0, TAU);
    g.fill();
    g.strokeStyle = '#d0202f';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(x, y, 24, 0, TAU);
    g.stroke();
    g.fillStyle = '#111';
    g.font = 'bold 22px Arial';
    g.fillText(String(lim), x, y + 1);
  }
  const arrow = (x, dir, on) => {
    g.fillStyle = on ? '#24b852' : '#16291d';
    if (on) {
      g.shadowColor = 'rgba(36, 184, 82, 0.45)';
      g.shadowBlur = 4;
    }
    g.beginPath();
    g.moveTo(x + dir * 26, 34);
    g.lineTo(x, 14);
    g.lineTo(x, 24);
    g.lineTo(x - dir * 18, 24);
    g.lineTo(x - dir * 18, 44);
    g.lineTo(x, 44);
    g.lineTo(x, 54);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
  };
  arrow(W / 2 - 150, -1, (P.haz || P.ind < 0) && blink);
  arrow(W / 2 + 150, 1, (P.haz || P.ind > 0) && blink);
  if (P.hand || P.autoHold) {
    const x = W / 2 + 60;
    const y = 34;
    const col = P.hand ? '#ff2a2a' : '#29e05a';
    g.strokeStyle = col;
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(x, y, 17, 0, TAU);
    g.stroke();
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(x, y, 23, s > 0 ? -0.9 : Math.PI - 0.9 + 0.0, s > 0 ? 0.9 : Math.PI + 0.9);
      g.stroke();
    }
    g.fillStyle = col;
    g.font = 'bold 20px Arial';
    g.fillText(P.hand ? 'P' : 'A', x, y + 1);
  }
  if (P.gearDenied > 0) {
    g.fillStyle = '#ffb020';
    g.font = 'bold 19px Arial';
    g.fillText('Erst anhalten', W / 2, 352);
  }
  dash.tex.needsUpdate = true;
  const live = hasLivePicture();
  if (
    dash.sctx &&
    (!dash.t ||
      dash.live !== live ||
      dash.gear !== P.gear ||
      performance.now() - dash.t > (live ? 180 : MAP.info?.city ? 1000 : 2000))
  ) {
    dash.t = performance.now();
    dash.live = live;
    dash.gear = P.gear;
    if (live) driveScreen(dash.sctx);
    else {
      dash.sctx.save();
      dash.sctx.scale(dash.sctx.canvas.width / 1024, dash.sctx.canvas.height / 592);
      screenDraw(dash.sctx);
      if (MAP.info?.city) streetBar(dash.sctx, 549, true);
      dash.sctx.restore();
    }
    dash.stex.needsUpdate = true;
  }
}

function simClock() {
  const base = { tag: 14 * 60 + 15, abend: 19 * 60 + 35, daemmerung: 21 * 60 + 10, nacht: 22 * 60 + 45 };
  const t = SIM.env?.time || 'tag';
  const w = SIM.env?.weather || 'klar';
  const mins = Math.floor((base[t] ?? 855) + (TR.time || 0) / 60) % 1440;
  const hm = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  const temp = w === 'regen' ? '15 °C' : w === 'nebel' ? '11 °C' : t === 'nacht' ? '14 °C' : '21 °C';
  return { hm, temp, date: tx('Mittwoch, 17. Juni', 'Wednesday, 17 June') };
}

function screenDraw(s) {
  const W = 1024;
  const H = 592;
  const clock = simClock();
  const hm = clock.hm;
  const bg = s.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0d1420');
  bg.addColorStop(1, '#151b26');
  s.fillStyle = bg;
  s.fillRect(0, 0, W, H);
  s.textBaseline = 'middle';
  const card = (x, y, w, h) => {
    s.fillStyle = '#1b2431';
    s.beginPath();
    const r = 22;
    s.moveTo(x + r, y);
    s.arcTo(x + w, y, x + w, y + h, r);
    s.arcTo(x + w, y + h, x, y + h, r);
    s.arcTo(x, y + h, x, y, r);
    s.arcTo(x, y, x + w, y, r);
    s.fill();
  };
  card(28, 76, 470, 250);
  s.fillStyle = '#f2f5f8';
  s.textAlign = 'center';
  s.font = '200 128px Arial';
  s.fillText(hm, 263, 186);
  s.font = '26px Arial';
  s.fillStyle = '#8f9aa8';
  s.fillText(clock.date, 263, 282);
  card(526, 76, 470, 250);
  s.fillStyle = '#2f80ed';
  s.fillRect(556, 106, 120, 120);
  s.fillStyle = '#fff';
  s.font = 'bold 44px Arial';
  s.fillText('FM', 616, 168);
  s.textAlign = 'left';
  s.fillStyle = '#f2f5f8';
  s.font = 'bold 38px Arial';
  s.fillText('Radio', 704, 136);
  s.font = '28px Arial';
  s.fillStyle = '#8f9aa8';
  s.fillText('98,5 MHz', 704, 186);
  s.fillStyle = '#2b3646';
  s.fillRect(556, 264, 410, 8);
  s.fillStyle = '#2f80ed';
  s.fillRect(556, 264, 150, 8);
  card(28, 350, 968, 140);
  s.textAlign = 'center';
  for (const [x, t] of [
    [190, '21,0°'],
    [834, '21,0°'],
  ]) {
    s.fillStyle = '#f2f5f8';
    s.font = '300 64px Arial';
    s.fillText(t, x, 420);
  }
  s.font = '26px Arial';
  s.fillStyle = '#8f9aa8';
  s.fillText('AUTO', 512, 398);
  s.fillStyle = '#5cc8ff';
  s.fillText('A/C', 512, 442);
  s.fillStyle = '#0a0d12';
  s.fillRect(0, 0, W, 56);
  s.fillRect(0, H - 80, W, 80);
  s.fillStyle = '#e8ecf0';
  s.font = '26px Arial';
  s.textAlign = 'left';
  s.fillText(hm, 24, 30);
  s.textAlign = 'right';
  s.fillText(clock.temp, W - 24, 30);
  s.textAlign = 'center';
  s.font = '22px Arial';
  const tabs = [
    tx('Start', 'Home'),
    'Radio',
    tx('Telefon', 'Phone'),
    tx('Fahrzeug', 'Vehicle'),
    tx('Klima', 'Climate'),
  ];
  tabs.forEach((t, i) => {
    const x = 102 + i * 205;
    s.fillStyle = i === 0 ? '#2f80ed' : '#222b37';
    s.fillRect(x - 90, H - 66, 180, 52);
    s.fillStyle = '#e8ecf0';
    s.fillText(t, x, H - 39);
  });
}
