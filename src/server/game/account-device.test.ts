// The marks of the account watch (#540): the device from the User-Agent,
// the keyed hashes and the private addresses.
import { describe, expect, it } from 'vitest';
import {
  deviceClass,
  deviceOf,
  isPrivateAddress,
  keyed,
  marksOf,
} from './account-device.ts';

const FIREFOX_LINUX =
  'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70';
const OPERA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SAMSUNG_TABLET =
  'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Safari/537.36';
const IPAD_CHROME =
  'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const FIREFOX_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15';
const EDGE_ANDROID =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0';

describe('the device of a User-Agent', () => {
  it('names the class, the browser family and its major version', () => {
    expect(deviceOf(FIREFOX_LINUX)).toEqual({
      kind: 'desktop',
      family: 'firefox',
      major: 133,
    });
    expect(deviceOf(CHROME_WINDOWS)).toEqual({
      kind: 'desktop',
      family: 'chrome',
      major: 131,
    });
    expect(deviceOf(EDGE)).toEqual({
      kind: 'desktop',
      family: 'edge',
      major: 131,
    });
    expect(deviceOf(OPERA)).toEqual({
      kind: 'desktop',
      family: 'opera',
      major: 115,
    });
    expect(deviceOf(SAFARI_IPHONE)).toEqual({
      kind: 'mobile',
      family: 'safari',
      major: 18,
    });
    expect(deviceOf(SAFARI_MAC)).toEqual({
      kind: 'desktop',
      family: 'safari',
      major: 18,
    });
    expect(deviceOf(CHROME_ANDROID)).toEqual({
      kind: 'mobile',
      family: 'chrome',
      major: 131,
    });
    expect(deviceOf(SAMSUNG_TABLET)).toEqual({
      kind: 'tablet',
      family: 'samsung',
      major: 26,
    });
    expect(deviceOf(IPAD_CHROME)).toEqual({
      kind: 'tablet',
      family: 'chrome',
      major: 131,
    });
    expect(deviceOf(FIREFOX_IPHONE)).toEqual({
      kind: 'mobile',
      family: 'firefox',
      major: 133,
    });
    expect(deviceOf(EDGE_ANDROID)).toEqual({
      kind: 'mobile',
      family: 'edge',
      major: 131,
    });
  });

  it('names no family for an unknown or missing User-Agent', () => {
    expect(deviceOf(undefined)).toEqual({
      kind: 'desktop',
      family: 'other',
      major: 0,
    });
    expect(deviceOf('curl/8.5.0')).toEqual({
      kind: 'desktop',
      family: 'other',
      major: 0,
    });
    expect(deviceOf('Opera/9.80 (Windows NT 6.1) Presto/2.12')).toEqual({
      kind: 'desktop',
      family: 'opera',
      major: 9,
    });
  });

  it('tells phones, tablets and desktops apart', () => {
    expect(deviceClass('Mozilla/5.0 (Linux; Android 14) Mobile')).toBe(
      'mobile',
    );
    expect(deviceClass('Mozilla/5.0 (Linux; Android 14)')).toBe('tablet');
    expect(deviceClass('Mozilla/5.0 (iPod touch)')).toBe('mobile');
    expect(deviceClass('Mozilla/5.0 (Tablet; rv:120.0)')).toBe('tablet');
    expect(deviceClass('Mozilla/5.0 Mobi')).toBe('mobile');
    expect(deviceClass('Mozilla/5.0 (Windows NT 10.0)')).toBe('desktop');
    expect(deviceClass('Androidish Mobileish')).toBe('desktop');
  });
});

describe('the marks of a request', () => {
  const salt = Buffer.alloc(32, 7);
  const other = Buffer.alloc(32, 8);

  it('are keyed hashes: hexadecimal, the same for the same input, never the input', () => {
    const mark = marksOf(salt, 'token-1', '203.0.113.5', FIREFOX_LINUX);
    for (const value of Object.values(mark)) {
      expect(value).toMatch(/^[0-9a-f]{64}$/);
      expect(value).not.toContain('203.0.113.5');
    }
    expect(marksOf(salt, 'token-1', '203.0.113.5', FIREFOX_LINUX)).toEqual(
      mark,
    );
    expect(mark.address).toBe(keyed(salt, 'address:203.0.113.5'));
    expect(mark.session).toBe(keyed(salt, 'session:token-1'));
    expect(mark.device).toBe(keyed(salt, 'device:desktop:firefox'));
    expect(mark.version).toBe(keyed(salt, 'version:desktop:firefox:133'));
  });

  it('differ with the salt, the session, the address and the device', () => {
    const mark = marksOf(salt, 'token-1', '203.0.113.5', FIREFOX_LINUX);
    expect(
      marksOf(other, 'token-1', '203.0.113.5', FIREFOX_LINUX).address,
    ).not.toBe(mark.address);
    expect(
      marksOf(salt, 'token-2', '203.0.113.5', FIREFOX_LINUX).session,
    ).not.toBe(mark.session);
    expect(
      marksOf(salt, 'token-1', '203.0.113.6', FIREFOX_LINUX).address,
    ).not.toBe(mark.address);
    const update = FIREFOX_LINUX.replace(/133/g, '134');
    const updated = marksOf(salt, 'token-1', '203.0.113.5', update);
    expect(updated.device).toBe(mark.device);
    expect(updated.version).not.toBe(mark.version);
    expect(
      marksOf(salt, 'token-1', '203.0.113.5', SAFARI_IPHONE).device,
    ).not.toBe(mark.device);
    // The prefix keeps the kinds apart.
    expect(keyed(salt, 'address:x')).not.toBe(keyed(salt, 'session:x'));
  });
});

describe('the private addresses', () => {
  it('are the private, loopback, link-local and shared IPv4 and IPv6 ranges', () => {
    for (const address of [
      '10.0.0.1',
      '127.0.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.10',
      '169.254.0.1',
      '100.64.0.1',
      '100.127.255.255',
      '::ffff:192.168.1.10',
      '::1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'FEBF::1',
    ])
      expect(isPrivateAddress(address), address).toBe(true);
  });

  it('are not the public ones', () => {
    for (const address of [
      '8.8.8.8',
      '172.15.0.1',
      '172.32.0.1',
      '192.169.0.1',
      '169.253.0.1',
      '100.63.0.1',
      '100.128.0.1',
      '11.0.0.1',
      '128.0.0.1',
      '2001:db8::1',
      'fec0::1',
      '::ffff:8.8.8.8',
      'unknown',
      // Anchored: an address with something before or after is no IPv4
      // address, and the IPv6 prefixes count only at the start.
      'x10.0.0.1',
      '10.0.0.1x',
      '10.0.0.1::ffff:',
      '2001:fc::1',
      '2001:fe80::1',
    ])
      expect(isPrivateAddress(address), address).toBe(false);
  });
});
