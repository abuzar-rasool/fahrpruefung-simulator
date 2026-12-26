import { CITY_PICTURES } from './city-pictures.js';
import * as THREE from 'three';
import { MAP } from '../core/map.js';
import { pictureTexture } from './pictures.js';

const PICTURES = {
  asph_d: CITY_PICTURES.asphalt,
  pave_d: CITY_PICTURES.pavement,
  gran_d: CITY_PICTURES.granite,
  gran_n: CITY_PICTURES.graniteNormal,
  leat_n: CITY_PICTURES.leather,
};
const SMALL_TOWN_PICTURES = {
  asph_n: new URL('../../assets/textures/clean_asphalt_normal_gl.jpg', import.meta.url).href,
  pave_n: new URL('../../assets/textures/patterned_concrete_pavers_normal_gl.jpg', import.meta.url).href,
  plas_d: new URL('../../assets/textures/white_plaster_02_detail.jpg', import.meta.url).href,
  plas_n: new URL('../../assets/textures/white_plaster_02_normal_gl.jpg', import.meta.url).href,
  brick_d: new URL('../../assets/textures/brick_wall_001_albedo.jpg', import.meta.url).href,
  brick_n: new URL('../../assets/textures/brick_wall_001_normal_gl.jpg', import.meta.url).href,
  roof_d: new URL('../../assets/textures/clay_roof_tiles_02_detail.jpg', import.meta.url).href,
  roof_n: new URL('../../assets/textures/clay_roof_tiles_02_normal_gl.jpg', import.meta.url).href,
  cob_d: new URL('../../assets/textures/cobblestone_floor_08_albedo.jpg', import.meta.url).href,
  bark_d: new URL('../../assets/textures/bark_brown_02_albedo.jpg', import.meta.url).href,
  bark_n: new URL('../../assets/textures/bark_brown_02_normal_gl.jpg', import.meta.url).href,
};

export const ENV_TEX = { img: {}, ready: null, surf: [] };

export function loadPictures() {
  if (typeof Image === 'undefined') return null;
  return (ENV_TEX.ready ??= Promise.all(
    Object.entries(MAP.info?.city ? PICTURES : { ...PICTURES, ...SMALL_TOWN_PICTURES }).map(
      ([name, href]) =>
        new Promise((ok) => {
          const image = new Image();
          image.onload = image.onerror = () => ok(image);
          image.src = href;
          ENV_TEX.img[name] = image;
        }),
    ),
  ));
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

export function glazing(materials, gpu = null) {
  const panorama = photo(CITY_PICTURES.shopWindows, true);
  const stores = photo(CITY_PICTURES.shopRooms);
  const homes = photo(CITY_PICTURES.homes);
  const walls = photo(CITY_PICTURES.walls);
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

export function photoPending(loading) {
  const ready = loading.catch(() => {});
  pendingPhotos.add(ready);
  ready.then(() => pendingPhotos.delete(ready));
}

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
  const ready = pictureTexture(url)
    .ready.then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = sharpness;
      if (repeat) tex.wrapS = THREE.RepeatWrapping;
      map.value = tex;
      enabled.value = 1;
    })
    .catch((err) => console.warn('Surface unavailable', url, err));
  photoPending(ready);
  return { map, enabled, ready };
}

let sharedPavers = null;
export function paverPhoto() {
  if (sharedPavers) return sharedPavers;
  sharedPavers = photo(CITY_PICTURES.pavers, true);
  sharedPavers.ready.then(() => {
    if (sharedPavers.map.value) sharedPavers.map.value.wrapT = THREE.RepeatWrapping;
  });
  return sharedPavers;
}

export const PAVEMENT = { tint: [0.93, 0.92, 0.89], light: 1.7, photo: 0.8, soaks: 0.4 };

export function roadFinish(gpu = null) {
  const image = photo(CITY_PICTURES.roads);
  const damage = photo(CITY_PICTURES.roadDamage, true);
  const pavers = paverPhoto();
  damage.ready.then(() => {
    if (damage.map.value) damage.map.value.wrapT = THREE.RepeatWrapping;
  });
  return (m, kind) => {
    if (kind === 3) m.userData.envWet = PAVEMENT.soaks;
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
            vec3 slabs = vec3(${PAVEMENT.tint}) * dot(stones, vec3(.3, .59, .11)) * ${PAVEMENT.light};
            diffuseColor.rgb = mix(diffuseColor.rgb, slabs, ${PAVEMENT.photo});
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
