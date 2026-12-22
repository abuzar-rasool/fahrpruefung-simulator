import { Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';

const vertexShader = `
  uniform vec4 rect;
  varying vec2 vUv;
  void main() {
    vUv = vec2(1.0 - uv.x, uv.y);
    gl_Position = vec4(rect.xy + position.xy * rect.zw, 0.0, 1.0);
  }
`;

const fragmentShader = `
  uniform sampler2D map;
  uniform vec2 extent;
  varying vec2 vUv;
  void main() {
    float r = min(12.0, extent.y * 0.17);
    vec2 p = (abs(vUv - 0.5) - 0.5) * extent + r;
    float d = length(max(p,0.0)) + min(max(p.x,p.y),0.0) - r;
    vec3 glass = texture2D(map, vUv).rgb * vec3(0.94, 0.97, 0.99);
    vec3 frame = mix(vec3(0.008,0.012,0.019),vec3(0.20,0.25,0.31),smoothstep(-1.6,-0.5,d));
    gl_FragColor = vec4(mix(glass,frame,smoothstep(-3.4,-2.5,d)),1.0-smoothstep(-1.0,0.0,d));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function mirrorPanel({ cam, rt, key }, renderer) {
  const rect = new Vector4();
  const extent = new Vector2();
  const material = renderer?.backend?.isWebGPUBackend
    ? renderer.cockpitNodes.mirrorPanel(rt.texture, rect, extent)
    : new ShaderMaterial({
        uniforms: { map: { value: rt.texture }, rect: { value: rect }, extent: { value: extent } },
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      });
  const mesh = new Mesh(new PlaneGeometry(1, 1), material);
  mesh.layers.set(1);
  mesh.name = key;
  mesh.frustumCulled = false;
  mesh.renderOrder = 10000;
  const place = (x, y, height, w, h) => {
    const width = height * cam.aspect;
    extent.set(width, height);
    rect.set((2 * x + width) / w - 1, 1 - (2 * y + height) / h, (2 * width) / w, (2 * height) / h);
    return width;
  };
  return { mesh, aspect: cam.aspect, place };
}

const SIDE = { top: 0.79, height: 0.16, tallest: 170, widest: 0.17, margin: 12 };
const EDGE = 0.94;
export function sideMirror(camera, mirror, renderer = null) {
  const { mesh, aspect, place } = mirrorPanel(mirror, renderer);
  mesh.name = 'sideMirror';
  mesh.visible = false;
  camera.add(mesh);
  const seen = new Vector3();
  return {
    resize(w, h) {
      const height = Math.min(SIDE.tallest, h * SIDE.height, (w * SIDE.widest) / aspect);
      place(w - height * aspect - SIDE.margin, h * SIDE.top, height, w, h);
    },
    show(wanted) {
      mesh.visible = false;
      if (!wanted) return false;
      camera.updateWorldMatrix(true, false);
      mirror.pl.getWorldPosition(seen).project(camera);
      mesh.visible = seen.z > 1 || Math.abs(seen.x) > EDGE;
      return mesh.visible;
    },
  };
}

export function mirrorStrip(camera, mirrors, renderer = null) {
  const strip = new Group();
  strip.name = 'mirrorCheck';
  strip.visible = false;
  strip.layers.set(1);
  const panels = [mirrors[1], mirrors[0], mirrors[2]].map((mirror) => mirrorPanel(mirror, renderer));
  for (const { mesh } of panels) strip.add(mesh);
  camera.add(strip);
  return {
    resize(w, h) {
      const gap = Math.min(9, w * 0.01);
      const aspect = panels.reduce((sum, p) => sum + p.aspect, 0);
      const height = Math.min(132, h * 0.13, (w * 0.9 - gap * 2) / aspect);
      const top = Math.max(h * 0.17, Math.min(84, h * 0.21));
      let x = (w - height * aspect - gap * 2) / 2;
      for (const p of panels) x += p.place(x, top, height, w, h) + gap;
    },
    show(visible) {
      const open = visible && !strip.visible;
      strip.visible = visible;
      return open;
    },
  };
}
