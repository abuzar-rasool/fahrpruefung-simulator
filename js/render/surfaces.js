import * as THREE from 'three';
import { MODELS_TEX } from '../data/models_tex.js';

export const ENV_TEX = { img: {}, ready: null, surf: [] };
if (typeof Image !== 'undefined')
  ENV_TEX.ready = Promise.all(
    Object.keys(MODELS_TEX).map(
      (k) =>
        new Promise((ok) => {
          const im = new Image();
          im.onload = im.onerror = () => ok(im);
          im.src = MODELS_TEX[k];
          ENV_TEX.img[k] = im;
        }),
    ),
  );

export function finishMasonry(texture, brick) {
  const g = texture.image.getContext('2d');
  const im = brick ? ENV_TEX.img.brick_d : ENV_TEX.img.plas_d;
  if (!im.naturalWidth) return;
  g.save();
  g.beginPath();
  g.rect(0, 0, 512, 512);
  for (const x of [0, 256])
    for (const y of [0, 256]) {
      const shutter = texture.fx === 'shutter';
      g.rect(x + (shutter ? 32 : 66), y + 48, shutter ? 192 : 124, 151);
    }
  g.clip('evenodd');
  g.globalCompositeOperation = brick ? 'source-over' : 'multiply';
  g.globalAlpha = brick ? 1 : 0.72;
  const size = brick ? 128 : 256;
  for (let x = 0; x < 512; x += size) for (let y = 0; y < 512; y += size) g.drawImage(im, x, y, size, size);
  g.restore();
  for (const x of [0, 256])
    for (const y of [0, 256]) {
      const shade = g.createLinearGradient(0, y + 197, 0, y + 219);
      shade.addColorStop(0, 'rgba(39,29,25,0.42)');
      shade.addColorStop(1, 'rgba(39,29,25,0)');
      g.fillStyle = shade;
      g.fillRect(x + 69, y + 197, 124, 22);
      g.strokeStyle = 'rgba(38,32,28,0.42)';
      g.lineWidth = 3;
      g.strokeRect(x + 71, y + 49, 114, 142);
    }
  texture.needsUpdate = true;
}

export function grainAtStreetLevel(m, grain) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.streetGrain = { value: grain };
    sh.vertexShader =
      'varying vec3 streetPoint;\n' +
      sh.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      streetPoint = (modelMatrix * vec4(transformed, 1.)).xyz;
    `,
      );
    sh.fragmentShader =
      'varying vec3 streetPoint; uniform sampler2D streetGrain;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      if(streetPoint.y < 0.145) {
        vec2 st = streetPoint.xz;
        float speck = texture2D(streetGrain, st * 0.43).g;
        float stain = texture2D(streetGrain, st * 0.048, 3.0).g;
        diffuseColor.rgb *= clamp(0.75 + 1.65 * (speck - 0.78) + 1.45 * (stain - 0.78),0.38,1.18);
      }
    `,
      );
  };
  m.customProgramCacheKey = () => 'street-grain';
}

export function blendFacade(material, reach) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':facade:' + reach;
  material.onBeforeCompile = (sh, renderer) => {
    before(sh, renderer);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
        float facadeDetail = 1. - smoothstep(${(reach * 0.6).toFixed(1)}, ${(reach * 0.9).toFixed(1)}, length(vViewPosition));
        diffuseColor.rgb = mix(diffuse, diffuseColor.rgb, facadeDetail);
        #include <color_fragment>
      `,
      )
      .replace('wg *= wg;', 'wg *= wg * facadeDetail;');
  };
}

export function glazing(materials, gpu = null, plain = null) {
  const panorama = photo(new URL('../../assets/textures/shop-panoramas.webp', import.meta.url).href, true);
  const stores = photo(new URL('../../assets/textures/shop-interiors.webp', import.meta.url).href);
  const homes = photo(new URL('../../assets/textures/apartments.webp', import.meta.url).href);
  const walls = photo(new URL('../../assets/textures/walls.webp', import.meta.url).href);
  if (gpu && plain)
    walls.ready.then(() => {
      if (walls.enabled.value) gpu.plaster(plain, walls.map.value);
    });
  for (const mat of materials) {
    const shop = mat.userData.envWin === 'shop';
    const finish = mat.map.fx;
    const rooms = shop ? stores : homes;
    if (gpu) {
      Promise.all([rooms.ready, panorama.ready, walls.ready]).then(() => {
        if (rooms.enabled.value && panorama.enabled.value && walls.enabled.value)
          gpu.facades(mat, rooms.map.value, panorama.map.value, walls.map.value, gpu.uniforms);
      });
      continue;
    }
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + ':panes:' + finish + shop;
    mat.onBeforeCompile = (sh, r) => {
      before(sh, r);
      sh.uniforms.panes = panorama.map;
      if (!shop) {
        sh.uniforms.walls = walls.map;
        sh.uniforms.hasWalls = walls.enabled;
        sh.fragmentShader =
          'uniform sampler2D walls; uniform float hasWalls;\n' +
          sh.fragmentShader.replace(
            '#include <map_fragment>',
            `
          #include <map_fragment>
          vec2 bayUV = vMapUv*2.;
          vec2 wallDx=dFdx(bayUV)*.49, wallDy=dFdy(bayUV)*.49;
          vec2 offset = abs(fract(bayUV)-vec2(.5,.52));
          if(hasWalls>0. && length(vViewPosition)<320. && (offset.x>${finish === 'shutter' ? '.376' : '.232'} || offset.y>.30)){
            vec2 section = ${finish === 'brick' ? 'vec2(0.,1.)' : 'vEnvSeed>.88?vec2(1.,0.):vEnvSeed>.18?vec2(1.,1.):vec2(0.)'};
            vec2 wallUV = (section + .01 + .98*abs(fract(bayUV*.5)*2.-1.))*.5;
            vec3 stone = textureGrad(walls,wallUV,wallDx,wallDy).rgb;
            ${finish === 'brick' ? '' : 'stone /= textureLod(walls, section*.5+.25, 9.).rgb;'}
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*stone, ${finish === 'brick' ? '.89' : '.62'});
          }
        `,
          );
      }
      sh.uniforms.rooms = rooms.map;
      sh.uniforms.hasRooms = rooms.enabled;
      sh.uniforms.hasPanes = panorama.enabled;
      sh.fragmentShader =
        'uniform sampler2D panes,rooms; uniform float hasPanes,hasRooms;\n' +
        sh.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec2 bayCoord = vMapUv * ${shop ? 'vec2(1.,5.)' : '2.'};
        vec2 pane = fract(bayCoord);
        vec2 roomScale = ${shop ? 'vec2(.4,.62)' : 'vec2(1.13,.925)'};
        vec2 roomDx = dFdx(bayCoord)*roomScale, roomDy = dFdy(bayCoord)*roomScale;
        float roomDetail = 1.-smoothstep(48.,115.,length(vViewPosition));
        bool glass = ${
          shop
            ? 'abs(pane.x-.5)<.435 && abs(pane.x-.5)>.014 && abs(pane.y-.425)<.303 && abs(pane.y-.62)>.011'
            : 'abs(pane.x-.5)<.19 && abs(pane.x-.5)>.014 && abs(pane.y-.53)<.24'
        };
        if(hasPanes>0. && glass && roomDetail>0.) {
          vec3 baseWindow = outgoingLight;
          vec3 toEye = cameraPosition-vEnvW;
          vec3 V = normalize(toEye);
          vec3 N = normalize(vEnvN);
          vec3 ray = reflect(-V,N);
          float angle = abs(dot(N,V));
          vec2 uv = vec2(atan(ray.z,ray.x)/6.2831853+.5,.125+clamp(ray.y,-.7,.7)*.164);
          vec3 street = texture2D(panes,uv).rgb;
          float daylight = mix(1.,max(.055,envBas.g),envOn);
          ${
            shop
              ? `
            float kind = floor(vMapUv.y*5.);
            float strip = kind==2. ? 1. : kind==3. ? 3. : 2.;
            float along = dot(V,cross(N,vec3(0.,1.,0.)));
            float bay = floor(vMapUv.x);
            vec2 room = vec2(.15 + vEnvSeed*.45 + bay*.17 + (pane.x-.5)*.165 - along*.104,
              (strip+.5)*.25 + (pane.y-.425)*.23);
            vec3 inside = texture2D(panes,room).rgb;
            float layers = kind==1. ? .44 : kind==2. ? .52 : .86;
            if(hasRooms>0. && kind>0.){
              vec2 cell = vec2(kind>=3. ? 1. : 0.,kind==1. || kind==3. ? 1. : 0.);
              float horizontal = mod(bay,2.)<.5 ? pane.x : 1.-pane.x;
              vec2 interior = vec2(.5 + (horizontal-.5)*.8 - along*.12, .5 + (pane.y-.425)*1.24);
              inside=textureGrad(rooms,(cell+clamp(interior,.025,.975))*.5,roomDx,roomDy).rgb;
              outgoingLight=mix(outgoingLight,inside*(.42+.51*daylight),.91);
            }else{
              outgoingLight=mix(outgoingLight,inside*vec3(.69,.61,.54), layers);
            }
          `
              : `
            if(hasRooms>0.){
              float kind=floor(4.*envH(floor(vMapUv*2.)+floor(vEnvSeed*997.)));
              vec2 cell=vec2(mod(kind,2.),floor(kind*.5));
              float along=dot(V,cross(N,vec3(0.,1.,0.)));
              vec2 interior=(pane-vec2(.5,.53))*vec2(2.26,1.85)+.5-vec2(along,0.)*.085;
              vec3 inside=textureGrad(rooms,(cell+clamp(interior,.03,.97))*.5,roomDx,roomDy).rgb;
              outgoingLight=mix(outgoingLight,inside*vec3(.77,.85,.96)*daylight,.84*clamp(daylight,0.,1.));
            }
          `
          }
          float fresnel = .14+.53*pow(1.-angle,3.);
          outgoingLight = mix(baseWindow,mix(outgoingLight,street*daylight*vec3(.66,.78,.9),fresnel),roomDetail);
        }
        #include <opaque_fragment>
      `,
        );
    };
  }
}

const pendingPhotos = new Set();

export function surfacesReady() {
  return Promise.all(pendingPhotos);
}

let sharpness = 8;
export function surfaceSharpness(level) {
  sharpness = level;
}

function photo(url, repeat = false) {
  const map = { value: null };
  const enabled = { value: 0 };
  const ready = new THREE.TextureLoader()
    .loadAsync(url)
    .then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = sharpness;
      if (repeat) tex.wrapS = THREE.RepeatWrapping;
      map.value = tex;
      enabled.value = 1;
    })
    .catch((err) => console.warn('Surface unavailable', url, err));
  pendingPhotos.add(ready);
  ready.then(() => pendingPhotos.delete(ready));
  return { map, enabled, ready };
}

let sharedPavers = null;
export function paverPhoto() {
  if (sharedPavers) return sharedPavers;
  sharedPavers = photo(new URL('../../assets/textures/pavers_gehweg_albedo.webp', import.meta.url).href, true);
  sharedPavers.ready.then(() => {
    if (sharedPavers.map.value) sharedPavers.map.value.wrapT = THREE.RepeatWrapping;
  });
  return sharedPavers;
}

export function roadFinish(gpu = null) {
  const image = photo(new URL('../../assets/textures/roads.webp', import.meta.url).href);
  const damage = photo(new URL('../../assets/textures/asphalt_damage_mask.webp', import.meta.url).href, true);
  const pavers = paverPhoto();
  damage.ready.then(() => {
    if (damage.map.value) damage.map.value.wrapT = THREE.RepeatWrapping;
  });
  return (m, kind) => {
    if (gpu) {
      Promise.all([image.ready, damage.ready, pavers.ready]).then(() => {
        if (image.enabled.value) gpu.road(m, kind, image.map.value, gpu.uniforms, damage.map.value, pavers.map.value);
      });
      return;
    }
    const before = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + ':surface2:' + kind;
    m.onBeforeCompile = (sh, r) => {
      before(sh, r);
      sh.uniforms.paving = image.map;
      sh.uniforms.pavingReady = image.enabled;
      sh.uniforms.damageMap = damage.map;
      sh.uniforms.damageReady = damage.enabled;
      sh.uniforms.paverMap = pavers.map;
      sh.uniforms.paverReady = pavers.enabled;
      sh.fragmentShader =
        'uniform sampler2D paving, damageMap, paverMap; uniform float pavingReady, damageReady, paverReady;\n' +
        sh.fragmentShader.replace(
          '#include <map_fragment>',
          `
        #include <map_fragment>
        if (pavingReady > 0.) {
          vec2 pos = vMapUv * ${kind === 3 ? '1.12' : '.64'};
          vec2 cell = floor(pos * .5);
          vec2 rnd = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
          vec2 tile = .02 + .96 * fract(pos * .5 + rnd * .17);
          vec2 dx = dFdx(pos) * .24;
          vec2 dy = dFdy(pos) * .24;
          ${
            kind === 3
              ? `
            vec3 stones = paverReady > 0.
              ? texture2D(paverMap, vMapUv * .78).rgb
              : textureGrad(paving, (tile + vec2(1., 0.)) * .5, dx, dy).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vec3(.97, .96, .93) * dot(stones, vec3(.3, .59, .11)) * 2.3, .88);
          `
              : `
            float grain = textureGrad(paving, (tile + vec2(${['0.,1.', '1.,1.', '0.,0.'][kind]})) * .5, dx, dy).g;
            float wear = clamp(grain * ${['5.4', '3.8', '8.6'][kind]}, .48, 1.75);
            float aged = smoothstep(.45, .72, texture2D(map, vMapUv * .053, 3.5).g);
            float cracks = damageReady > 0. ? texture2D(damageMap, vMapUv * .19).g : 0.7;
            float patchTone = mix(1.0, clamp(0.68 + cracks * 0.52, 0.62, 1.18), aged * 0.65);
            diffuseColor.rgb *= mix(1., wear, .5) * patchTone * vec3(1.05, 1., .93);
          `
          }
        }
        `,
        );
    };
  };
}
