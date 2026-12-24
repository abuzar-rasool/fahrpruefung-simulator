import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const UA = 'fahrsim-asset-fetch/1.0 (sign images for a driving simulator)';
export const SIGN_FILES = {
  stop: 'Zeichen 206 - Halt! Vorfahrt gewähren! StVO 2017.svg',
  yield: 'Zeichen 205 - Vorfahrt gewähren! StVO 1970.svg',
  prio: 'Zeichen 306 - Vorfahrtstraße, StVO 1970.svg',
  vorfahrt: 'Zeichen 301 - Vorfahrt, StVO 1970.svg',
  round: 'Zeichen 215 - Kreisverkehr, StVO 2000.svg',
  l10: 'Zeichen 274-10 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l20: 'Zeichen 274-20 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l30: 'Zeichen 274-30 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l40: 'Zeichen 274-40 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l50: 'Zeichen 274-50 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l60: 'Zeichen 274-60 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l70: 'Zeichen 274-70 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l80: 'Zeichen 274-80 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l100: 'Zeichen 274-100 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l120: 'Zeichen 274-120 - Zulässige Höchstgeschwindigkeit, StVO 2017.svg',
  l30end: 'Zeichen 278-30 - Ende der zulässigen Höchstgeschwindigkeit, StVO 2017.svg',
  z30: 'Zeichen 274.1 - Beginn einer Tempo 30-Zone, StVO 2013.svg',
  z30end: 'Zeichen 274.2 - Ende einer Tempo 30-Zone (einseitig), StVO 2013.svg',
  vb: 'Zeichen 325.1 - Beginn eines verkehrsberuhigten Bereichs, StVO 2009.svg',
  vbend: 'Zeichen 325.2 - Ende eines verkehrsberuhigten Bereichs, StVO 2009.svg',
  fstr: 'Zeichen 244.1 - Beginn einer Fahrradstraße, StVO 2013.svg',
  fstrend: 'Zeichen 244.2 - Ende einer Fahrradstraße, StVO 2013.svg',
  sack: 'Zeichen 357-50 - Durchlässige Sackgasse für Fußgänger und Radverkehr, StVO 2009.svg',
  bike: 'Zeichen 237 - Sonderweg Radfahrer, StVO 1992.svg',
  rw240: 'Zeichen 240 - Gemeinsamer Fuß- und Radweg, StVO 1992.svg',
  rw241: 'Zeichen 241-30 - getrennter Rad- und Fußweg, StVO 1992.svg',
  walk: 'Zeichen 239 - Sonderweg Fußgänger, StVO 1992.svg',
  noentry: 'Zeichen 267 - Verbot der Einfahrt, StVO 1970.svg',
  nolkw: 'Zeichen 253 - Verbot für Kraftfahrzeuge mit einem zulässigen Gesamtgewicht, StVO 1992.svg',
  noveh: 'Zeichen 250 - Verbot für Fahrzeuge aller Art, StVO 1970.svg',
  nopark: 'Zeichen 286 - Eingeschränktes Halteverbot, StVO 1970.svg',
  nostop: 'Zeichen 283 - Absolutes Haltverbot, StVO 2017.svg',
  park: 'Zeichen 314 - Parken, StVO 2017.svg',
  parkhaus: 'Zeichen 314-50 - Parkhaus, Parkgarage, StVO 2017.svg',
  ow_r: 'Zeichen 220-20 - Einbahnstraße, rechtsweisend, StVO 2017.svg',
  ow_l: 'Zeichen 220-10 - Einbahnstraße, linksweisend, StVO 2017.svg',
  kinder: 'Zeichen 136-10 - Kinder, Aufstellung rechts, StVO 1992.svg',
  peds: 'Zeichen 133-10 - Fußgänger (Aufstellung rechts), StVO 1992.svg',
  bikewarn: 'Zeichen 138-10 - Radverkehr, StVO 2013.svg',
  danger: 'Zeichen 101 - Gefahrstelle, StVO 1970.svg',
  slip: 'Zeichen 114 - Schleuder- oder Rutschgefahr, StVO 2013.svg',
  bumps: 'Zeichen 112 – Unebene Fahrbahn, StVO 1970.svg',
  wild: 'Zeichen 142-10 - Wildwechsel, Aufstellung rechts, StVO 1992.svg',
  signals: 'Zeichen 131 - Lichtzeichenanlage, StVO 1970.svg',
  narrowR: 'Zeichen 121-10 - einseitig (rechts) verengte Fahrbahn, StVO 1992.svg',
  zebra: 'Zeichen 350-10 - Fußgängerüberweg (rechts), StVO 1992.svg',
  gv208: 'Zeichen 208 - Dem Gegenverkehr Vorrang gewähren! 600x600, StVO 1992.svg',
  gv308: 'Zeichen 308 - Vorrang vor dem Gegenverkehr, StVO 1992.svg',
  andreas: 'Zeichen 201-50 – Andreaskreuz - Dem Schienenverkehr Vorrang gewähren! StVO 1992.svg',
  railwarn: 'Zeichen 151 - Bahnübergang, StVO 2013.svg',
  works: 'Zeichen 123 - Arbeitsstelle, StVO 2013.svg',
  halt: 'Zeichen 224 - Haltestelle, StVO 2017.svg',
  gp: 'Zeichen 720 - Grünpfeil, StVO 1994.svg',
  ab: 'Zeichen 330.1 - Autobahn, StVO 2013.svg',
  abend: 'Zeichen 330.2 - Ende der Autobahn, StVO 2013.svg',
  'zz:Anlieger frei': 'Zusatzzeichen 1020-30 - Anlieger frei (600x330), StVO 1992.svg',
  'zz:@bike': 'Zusatzzeichen 1022-10 - Radfahrer frei, StVO 1992.svg',
  'zz:Lieferverkehr|frei': 'Zusatzzeichen 1026-35 - Lieferverkehr frei, StVO 1992.svg',
  'zz:@lkw':
    'Zusatzzeichen 1048-12 - nur Kraftfahrzeuge mit einem zulässigen Gesamtgewicht über 2,8 t, einschließlich ihrer Anhänger, und Zugmaschinen, ausgenommen Personenkraftwagen und Kraftomnibusse, StVO 1992.svg',
  'zz:@wet': 'Zusatzzeichen 1052-36 - bei Nässe, StVO 1992.svg',
  nokfz: 'Zeichen 260 - Verbot für Krafträder und Mofas und sonstige mehrspurige Kraftfahrzeuge, StVO 1992.svg',
  mustR: 'Zeichen 209 - Vorgeschriebene Fahrtrichtung, rechts, StVO 2017.svg',
  mustL: 'Zeichen 209-10 - Vorgeschriebene Fahrtrichtung, links, StVO 2017.svg',
  mustS: 'Zeichen 209-30 - Vorgeschriebene Fahrtrichtung, Geradeaus, StVO 2017.svg',
  mustSR: 'Zeichen 214 - Vorgeschriebene Fahrtrichtung, Geradeaus oder rechts, StVO 2017.svg',
  mustSL: 'Zeichen 214-10 - Vorgeschriebene Fahrtrichtung, Geradeaus oder links, StVO 2017.svg',
};
const PLATE = (code) => /^(zz|ow_)/.test(code);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, kind = 'json') {
  for (let k = 0; k < 6; k++) {
    const r = spawnSync('curl', ['-s', '-w', '\n%{http_code}', '-A', UA, url.replace(/\?utm_.*$/, '')], {
      encoding: 'utf8',
      maxBuffer: 64 << 20,
    });
    const i = r.stdout.lastIndexOf('\n');
    const code = +r.stdout.slice(i + 1);
    const body = r.stdout.slice(0, i);
    if (code === 429) {
      await sleep(15000 * (k + 1));
      continue;
    }
    if (code !== 200) throw new Error(code + ' ' + url);
    return kind === 'json' ? JSON.parse(body) : body;
  }
  throw new Error('rate limited: ' + url);
}

export function cleanSvg(svg) {
  const out = [];
  let s = svg;
  const cut = (re, what) => {
    s = s.replace(re, () => {
      out.push(what);
      return '';
    });
  };
  cut(/<script[\s\S]*?<\/script\s*>/gi, 'script');
  cut(/<script[^>]*\/>/gi, 'script');
  cut(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, 'foreignObject');
  cut(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, 'event handler');
  cut(/\s(?:xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, 'external link');
  cut(/<!DOCTYPE[\s\S]*?(\]\s*)?>/i, 'doctype');
  return [s, out];
}

const webp = (png) =>
  'data:image/webp;base64,' +
  execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-q', '100', '-m', '6', '-o', '-', '--', '-'], {
    input: Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'),
  }).toString('base64');

async function main(only) {
  const dir = path.join(os.tmpdir(), 'fahrsim-signs-download');
  fs.mkdirSync(dir, { recursive: true });
  const codes = Object.keys(SIGN_FILES);
  const unknown = only.filter((c) => !SIGN_FILES[c]);
  if (unknown.length) throw new Error('unknown sign codes: ' + unknown.join(', '));
  const kept = only.length ? (await import('../js/data/signs.js')).SIGN_IMG : {};
  const info = {};
  for (let i = 0; i < codes.length; i += 40) {
    const titles = codes
      .slice(i, i + 40)
      .map((c) => 'File:' + SIGN_FILES[c])
      .join('|');
    const d = await get(
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&titles=' +
        encodeURIComponent(titles),
    );
    const norm = new Map((d.query.normalized || []).map((n) => [n.to, n.from]));
    for (const p of Object.values(d.query.pages)) {
      const t = (norm.get(p.title) || p.title).replace(/^File:/, '');
      const code = codes.find((c) => SIGN_FILES[c] === t || 'File:' + SIGN_FILES[c] === norm.get(p.title));
      if (!p.imageinfo) {
        if (only.includes(code)) throw new Error('missing on Wikimedia Commons: ' + t);
        console.log('MISSING', t);
        continue;
      }
      const ii = p.imageinfo[0];
      const m = ii.extmetadata || {};
      info[code] = {
        url: ii.url,
        page: ii.descriptionurl,
        licence: (m.LicenseShortName && m.LicenseShortName.value) || '?',
      };
    }
    await sleep(1500);
  }
  const br = await browser();
  const page = await (await br.newContext()).newPage();
  const out = {};
  await page.setContent('<!doctype html><title>r</title>');
  for (const code of codes) {
    const I = info[code];
    if (!I) continue;
    if (only.length && !only.includes(code) && kept[code]) {
      out[code] = kept[code];
      I.bytes = kept[code].length;
      continue;
    }
    const file = path.join(dir, code.replace(/[^a-z0-9]/gi, '_') + '.svg');
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, await get(I.url, 'text'));
      await sleep(4000);
    }
    const [svg, removed] = cleanSvg(fs.readFileSync(file, 'utf8'));
    if (removed.length) console.log(code, 'removed:', [...new Set(removed)].join(', '));
    const png = await page.evaluate(
      async ([b64, plate]) => {
        const img = new Image();
        img.src = 'data:image/svg+xml;base64,' + b64;
        await img.decode();
        let w = img.naturalWidth || 600;
        let h = img.naturalHeight || 600;
        const bw = 256;
        const bh = plate ? 128 : 256;
        const k = Math.min(bw / w, bh / h);
        w = Math.round(w * k);
        h = Math.round(h * k);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        return c.toDataURL('image/png');
      },
      [Buffer.from(svg).toString('base64'), PLATE(code)],
    );
    out[code] = webp(png);
    I.bytes = out[code].length;
  }
  await br.close();
  const js =
    'export const SIGN_IMG = {\n' +
    codes
      .filter((c) => out[c])
      .map((c) => '  ' + JSON.stringify(c) + ': ' + JSON.stringify(out[c]) + ',')
      .join('\n') +
    '\n};\n';
  fs.writeFileSync(path.join(ROOT, 'js', 'data', 'signs.js'), js);
  const md = [
    '# Traffic sign images',
    '',
    'The traffic signs are the official drawings of the German Verkehrszeichenkatalog, as SVG files from Wikimedia Commons.',
    'They are in the public domain in Germany (§ 5 Abs. 1 UrhG). The table shows the licence that Commons gives.',
    '',
    '`tools/build_signs.js` downloads the drawings and writes `js/data/signs.js` and this page. The game itself draws signs with',
    'free text, such as town names and direction signs (`js/render/world.js`).',
    '',
    '| Game code | Sign | Licence | Source |',
    '|---|---|---|---|',
    ...codes
      .filter((c) => info[c])
      .map(
        (c) =>
          `| \`${c}\` | ${SIGN_FILES[c].replace(/\.svg$/, '').replace(/\|/g, '/')} | ${info[c].licence} | ${info[c].page} |`,
      ),
    '',
  ];
  fs.writeFileSync(path.join(ROOT, 'docs', 'SIGNS.md'), md.join('\n'));
  console.log(
    'signs:',
    Object.keys(out).length,
    'of',
    codes.length,
    '| js/data/signs.js',
    Math.round(js.length / 1024),
    'KB | downloads in',
    dir,
  );
}
if (process.argv[1] === import.meta.filename) await main(process.argv.slice(2));
