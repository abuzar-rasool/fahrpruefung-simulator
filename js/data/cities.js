export const CITIES = [
  {
    id: 'offenbach',
    city: 'offenbach',
    pick: 'offenbach-city',
    version: 1,
    profile: 'exam',
    defaultArea: true,
    de: 'Offenbach – ganze Stadt (Beta)',
    en: 'Offenbach – whole city (Beta)',
    areaDe: 'Ganze Stadt',
    areaEn: 'Whole city',
    lineDe: 'Alle Straßen, echte Gebäude',
    lineEn: 'Every street, real buildings',
    pic: 'offenbach',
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
    lineDe: 'Nord: Kreisverkehre, Tempo 30 & Ausfallstraßen',
    lineEn: 'North: roundabouts, 30 zones & feeder roads',
    pic: 'frankfurt',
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
    lineDe: 'West: Am Römerhof, Bockenheim & Hauptstraßen',
    lineEn: 'West: Am Römerhof, Bockenheim & main roads',
    pic: 'frankfurt',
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
    lineDe: 'Zentrum: Skyline, Mainufer, U-/S-Bahn & Tram',
    lineEn: 'Centre: skyline, Main riverfront, U-/S-Bahn & tram',
    pic: 'frankfurt',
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
    de: 'Offenbach – ganze Stadt',
    en: 'Offenbach – whole city',
    lineDe: 'Alle Straßen, echte Gebäude',
    lineEn: 'Every street, real buildings',
    badgeDe: 'Prüfungsstrecke · Beta',
    badgeEn: 'Test route · Beta',
    pic: 'offenbach',
  },
  frankfurt: {
    shortDe: 'Frankfurt',
    shortEn: 'Frankfurt',
    de: 'Frankfurt am Main',
    en: 'Frankfurt am Main',
    lineDe: 'Probeprüfung (max. 20 Min) & freies Üben',
    lineEn: 'Mock test (max 20 min) & free practice',
    badgeDe: '3 Prüfgebiete',
    badgeEn: '3 test areas',
    pic: 'frankfurt',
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
    lineDe: lead.lineDe,
    lineEn: lead.lineEn,
    badgeDe: 'Echte Stadt',
    badgeEn: 'Real city',
    pic: lead.pic || lead.id,
  };
  return { id: cityId, defaultPick: lead.pick, areas, ...meta };
});

export const CITY_GROUP_BY_ID = Object.fromEntries(CITY_GROUPS.map((g) => [g.id, g]));
