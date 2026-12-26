import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';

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

const SIDE = { top: 0.79, height: 0.16, tallest: 170, widest: 0.17, margin: 12 };
const PEDALS = 142;
const EDGE = 0.94;

export function sideMirror(camera, { cam, pl, rt }, renderer = null) {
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
  mesh.name = 'sideMirror';
  mesh.layers.set(1);
  mesh.visible = mesh.frustumCulled = false;
  mesh.renderOrder = 10000;
  camera.add(mesh);
  const seen = new Vector3();
  const screen = { w: 1, h: 1, touch: false };
  const place = () => {
    const { w, h, touch } = screen;
    const height = Math.min(SIDE.tallest, h * SIDE.height, (w * SIDE.widest) / cam.aspect);
    const width = height * cam.aspect;
    const top = touch ? h - PEDALS - SIDE.margin - height : h * SIDE.top;
    extent.set(width, height);
    rect.set(1 - (width + 2 * SIDE.margin) / w, 1 - (2 * top + height) / h, (2 * width) / w, (2 * height) / h);
  };
  return {
    resize(w, h) {
      Object.assign(screen, { w, h });
      place();
    },
    show(wanted, touch = false) {
      mesh.visible = false;
      if (!wanted) return false;
      if (touch !== screen.touch) {
        screen.touch = touch;
        place();
      }
      camera.updateWorldMatrix(true, false);
      pl.getWorldPosition(seen).project(camera);
      mesh.visible = seen.z > 1 || Math.abs(seen.x) > EDGE;
      return mesh.visible;
    },
  };
}
