export const CITIES = [
  {
    id: 'offenbach',
    city: 'offenbach',
    pick: 'offenbach-city',
    version: 1,
    profile: 'exam',
    defaultArea: true,
    de: 'Offenbach · TÜV Offenbach',
    en: 'Offenbach · TÜV Offenbach',
    areaDe: 'TÜV Offenbach',
    areaEn: 'TÜV Offenbach',
    lineDe: 'Ganze Stadt, Landstraßen und die A 3',
    lineEn: 'Whole city, country roads and the A 3',
    fits: true,
    mockTest: true,
    autobahn: true,
  },
  {
    id: 'frankfurt-kalbach',
    city: 'frankfurt',
    pick: 'frankfurt-kalbach-city',
    version: 1,
    profile: 'district',
    defaultArea: true,
    de: 'Frankfurt · TÜV Kalbach',
    en: 'Frankfurt · TÜV Kalbach',
    areaDe: 'TÜV Kalbach',
    areaEn: 'TÜV Kalbach',
    lineDe: 'Kreisverkehre, Tempo 30, Ausfallstraßen',
    lineEn: 'Roundabouts, 30 zones, roads out of town',
    fits: false,
    mockTest: true,
    autobahn: false,
  },
  {
    id: 'frankfurt-rebstock',
    city: 'frankfurt',
    pick: 'frankfurt-rebstock-city',
    version: 1,
    profile: 'district',
    de: 'Frankfurt · TÜV Rebstock',
    en: 'Frankfurt · TÜV Rebstock',
    areaDe: 'TÜV Rebstock',
    areaEn: 'TÜV Rebstock',
    lineDe: 'Am Römerhof, Bockenheim, große Hauptstraßen',
    lineEn: 'Am Römerhof, Bockenheim, wide main roads',
    fits: false,
    mockTest: true,
    autobahn: false,
  },
  {
    id: 'frankfurt',
    city: 'frankfurt',
    pick: 'frankfurt-city',
    version: 1,
    profile: 'district',
    de: 'Frankfurt · Innenstadt',
    en: 'Frankfurt · City centre',
    areaDe: 'Innenstadt',
    areaEn: 'City centre',
    lineDe: 'Hochhäuser, Mainufer, Straßenbahnen',
    lineEn: 'Towers, riverside, trams',
    fits: false,
    mockTest: true,
    autobahn: false,
  },
];

export const CITY_BY_ID = Object.fromEntries(CITIES.map((c) => [c.id, c]));

const GROUP_META = {
  offenbach: {
    shortDe: 'Offenbach',
    shortEn: 'Offenbach',
    de: 'Offenbach am Main',
    en: 'Offenbach am Main',
  },
  frankfurt: {
    shortDe: 'Frankfurt',
    shortEn: 'Frankfurt',
    de: 'Frankfurt am Main',
    en: 'Frankfurt am Main',
  },
};

export const CITY_GROUPS = [...new Set(CITIES.map((c) => c.city))].map((cityId) => {
  const areas = CITIES.filter((c) => c.city === cityId);
  const lead = areas.find((c) => c.defaultArea) || areas[0];
  const meta = GROUP_META[cityId] || {
    shortDe: lead.de,
    shortEn: lead.en,
    de: lead.de,
    en: lead.en,
  };
  return { id: cityId, defaultPick: lead.pick, areas, ...meta };
});

export const CITY_GROUP_BY_ID = Object.fromEntries(CITY_GROUPS.map((g) => [g.id, g]));
