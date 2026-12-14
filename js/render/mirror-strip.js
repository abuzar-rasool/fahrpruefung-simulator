import { Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4 } from 'three';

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

export function mirrorStrip(camera, mirrors, renderer = null) {
  const strip = new Group();
  strip.name = 'mirrorCheck';
  strip.visible = false;
  strip.layers.set(1);
  const plane = new PlaneGeometry(1, 1);
  const order = [mirrors[1], mirrors[0], mirrors[2]];
  const panels = order.map(({ cam, rt, key }) => {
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
    const panel = new Mesh(plane, material);
    panel.layers.set(1);
    panel.name = key;
    panel.frustumCulled = false;
    panel.renderOrder = 10000;
    strip.add(panel);
    return { aspect: cam.aspect, rect, extent };
  });
  camera.add(strip);
  return {
    resize(w, h) {
      const gap = Math.min(9, w * 0.01);
      const aspect = panels.reduce((sum, p) => sum + p.aspect, 0);
      const height = Math.min(132, h * 0.13, (w * 0.9 - gap * 2) / aspect);
      const top = Math.max(h * 0.17, Math.min(84, h * 0.21));
      let x = (w - height * aspect - gap * 2) / 2;
      for (const p of panels) {
        const width = height * p.aspect;
        p.extent.set(width, height);
        p.rect.set((2 * x + width) / w - 1, 1 - (2 * top + height) / h, (2 * width) / w, (2 * height) / h);
        x += width + gap;
      }
    },
    show(visible) {
      const open = visible && !strip.visible;
      strip.visible = visible;
      return open;
    },
  };
}
