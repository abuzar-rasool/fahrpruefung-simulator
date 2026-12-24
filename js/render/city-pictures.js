export const CITY_PICTURES = {
  foliage: new URL('../../assets/textures/foliage.webp', import.meta.url).href,
  roads: new URL('../../assets/textures/roads.webp', import.meta.url).href,
  walls: new URL('../../assets/textures/walls.webp', import.meta.url).href,
  asphalt: new URL('../../assets/textures/clean_asphalt_albedo.jpg', import.meta.url).href,
  asphaltNormal: new URL('../../assets/textures/asphalt_weathered_normal.webp', import.meta.url).href,
  grass: new URL('../../assets/textures/grass_central_albedo.webp', import.meta.url).href,
  pavement: new URL('../../assets/textures/patterned_concrete_pavers_albedo.jpg', import.meta.url).href,
  roofNormal: new URL('../../assets/textures/roof_slate_normal.webp', import.meta.url).href,
  paversNormal: new URL('../../assets/textures/pavers_gehweg_normal.webp', import.meta.url).href,
  pavers: new URL('../../assets/textures/pavers_gehweg_albedo.webp', import.meta.url).href,
  homes: new URL('../../assets/textures/apartments.webp', import.meta.url).href,
  shopRooms: new URL('../../assets/textures/shop-interiors.webp', import.meta.url).href,
  shopWindows: new URL('../../assets/textures/shop-panoramas.webp', import.meta.url).href,
  granite: new URL('../../assets/textures/granite_tile_detail.jpg', import.meta.url).href,
  graniteNormal: new URL('../../assets/textures/granite_tile_normal_gl.jpg', import.meta.url).href,
  leather: new URL('../../assets/textures/fabric_leather_02_normal_gl.jpg', import.meta.url).href,
  gutter: new URL('../../assets/textures/gutter_cobble_albedo.webp', import.meta.url).href,
  gutterNormal: new URL('../../assets/textures/gutter_cobble_normal.webp', import.meta.url).href,
  roadDamage: new URL('../../assets/textures/asphalt_damage_mask.webp', import.meta.url).href,
  daySky: new URL('../../assets/hdri/kloofendal-sky.webp', import.meta.url).href,
};

export function askForCityPictures() {
  for (const href of Object.values(CITY_PICTURES)) new Image().src = href;
}
