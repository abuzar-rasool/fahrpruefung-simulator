import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceType, phoneAllowed, phoneBlocked } from '../../js/app/device.js';

function fakeWindow({ coarse, width, height, search = '' }) {
  return {
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' && coarse }),
    screen: { width, height },
    location: { search },
  };
}

test('a touch screen with a short side under 600 px is a phone', () => {
  assert.equal(deviceType(fakeWindow({ coarse: true, width: 390, height: 844 })), 'mobile');
  assert.equal(deviceType(fakeWindow({ coarse: true, width: 844, height: 390 })), 'mobile');
});

test('a larger touch screen is a tablet and is not blocked', () => {
  const tablet = fakeWindow({ coarse: true, width: 820, height: 1180 });
  assert.equal(deviceType(tablet), 'tablet');
  assert.equal(phoneBlocked(tablet), false);
});

test('a mouse or trackpad as the main pointer is a desktop, even on a small window', () => {
  assert.equal(deviceType(fakeWindow({ coarse: false, width: 400, height: 500 })), 'desktop');
  assert.equal(deviceType({ screen: { width: 390, height: 844 }, location: { search: '' } }), 'desktop');
});

test('a phone is blocked unless the address has ?phone', () => {
  assert.equal(phoneBlocked(fakeWindow({ coarse: true, width: 390, height: 844 })), true);
  assert.equal(phoneBlocked(fakeWindow({ coarse: true, width: 390, height: 844, search: '?nointro&phone' })), false);
  assert.equal(phoneAllowed('?phonebook'), false);
});
