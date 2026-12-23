import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { deviceType } from '../../js/app/device.js';

const PHONE = { coarse: true, width: 390, height: 844 };
const TABLET = { coarse: true, width: 820, height: 1180 };
const COMPUTER = { coarse: false, width: 1440, height: 900 };
const SITE = 'https://glowlane.test/simulator/';
const FRIENDS_DRIVE = 'seed=7&town=offenbach&city=1&route=exam&go=exam';

const source = (file) => fs.readFileSync(new URL('../../public/' + file, import.meta.url), 'utf8');
const HEAD_SCRIPT = {
  '/simulator/': { code: source('landing/start.js'), dataset: { game: './drive.html' } },
  '/simulator/drive.html': { code: source('boot.js'), dataset: {} },
};

const matchMedia = ({ coarse }) => {
  return (query) => ({ matches: query === '(pointer: coarse)' && coarse });
};

function fakeWindow({ coarse, width, height }) {
  return { matchMedia: matchMedia({ coarse }), screen: { width, height } };
}

function load(address, referrer, device) {
  const at = new URL(address);
  const { code, dataset } = HEAD_SCRIPT[at.pathname];
  const classes = new Set();
  const root = {
    dataset: { ...dataset },
    style: { setProperty() {} },
    classList: { add: (name) => classes.add(name), contains: (name) => classes.has(name) },
  };
  let next = null;
  const listen = () => {};
  vm.runInNewContext(code, {
    document: { documentElement: root, referrer, readyState: 'loading', addEventListener: listen },
    window: { addEventListener: listen },
    location: {
      href: at.href,
      search: at.search,
      hash: at.hash,
      replace: (to) => (next = new URL(to, at).href),
    },
    matchMedia: matchMedia(device),
    screen: { width: device.width, height: device.height },
    navigator: { language: 'de-DE' },
    localStorage: { getItem: () => null },
    setTimeout: listen,
    Image: class {},
    URL,
  });
  return { next, root, classes };
}

function follow(address, device) {
  let at = new URL(address, SITE).href;
  let referrer = '';
  for (let pages = 1; ; pages++) {
    const { next, root, classes } = load(at, referrer, device);
    if (!next) return { at: at.slice(SITE.length), pages, drive: root.dataset.drive, phone: classes.has('phone') };
    assert.ok(pages < 3, 'sent back and forth from ' + address);
    referrer = at.replace(/#.*/, '');
    at = next;
  }
}

test('a touch screen with a short side under 600 px is a phone', () => {
  assert.equal(deviceType(fakeWindow(PHONE)), 'mobile');
  assert.equal(deviceType(fakeWindow({ coarse: true, width: 844, height: 390 })), 'mobile');
});

test('a larger touch screen is a tablet', () => {
  assert.equal(deviceType(fakeWindow(TABLET)), 'tablet');
});

test('a mouse or trackpad as the main pointer is a desktop, even on a small window', () => {
  assert.equal(deviceType(fakeWindow({ coarse: false, width: 400, height: 500 })), 'desktop');
  assert.equal(deviceType({ screen: { width: 390, height: 844 } }), 'desktop');
});

test('a phone stays on the start page, which remembers the drive somebody sent', () => {
  for (const link of ['drive.html?' + FRIENDS_DRIVE, '?' + FRIENDS_DRIVE]) {
    const { at, drive, phone } = follow(link, PHONE);
    assert.equal(at, '?' + FRIENDS_DRIVE, link);
    assert.equal(drive, './drive.html?' + FRIENDS_DRIVE, link);
    assert.equal(phone, true, link);
  }
  for (const link of ['', 'drive.html', '?fbclid=abc']) {
    const { at, drive, phone } = follow(link, PHONE);
    assert.equal(at, link.replace('drive.html', ''));
    assert.equal(drive, undefined);
    assert.equal(phone, true);
  }
});

test('a computer, a tablet and a phone with ?phone go straight to the drive', () => {
  for (const [device, extra] of [
    [COMPUTER, ''],
    [TABLET, ''],
    [PHONE, '&phone'],
  ]) {
    const drive = 'drive.html?' + FRIENDS_DRIVE + extra;
    assert.deepEqual([follow(drive, device).at, follow(drive, device).pages], [drive, 1]);
    assert.deepEqual([follow('?' + FRIENDS_DRIVE + extra, device).at, follow(drive, device).phone], [drive, false]);
  }
  assert.equal(follow('', COMPUTER).at, '');
  assert.equal(follow('drive.html', TABLET).at, 'drive.html');
});

test('the drive never sends a phone back to a start page that has just sent it there', () => {
  const start = SITE + '?' + FRIENDS_DRIVE;
  assert.equal(load(SITE + 'drive.html?' + FRIENDS_DRIVE, start, PHONE).next, null);
  assert.equal(load(SITE + 'drive.html?' + FRIENDS_DRIVE, 'https://chat.test/', PHONE).next, start);
});
