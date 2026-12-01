// What the account watch keeps of a request (#540, owner, 2026-11-30 and
// 2026-12-01): the address, the session and the device only as a keyed hash
// (HMAC-SHA-256 with the secret salt of the server, address-salt.ts), never
// in plain text. The device is its class and its browser family, read from
// the User-Agent; the version is the same with the major version of the
// browser, so a known device whose version differs between two sessions at
// once is told apart from a known one.
import { createHmac } from 'node:crypto';

/** The class of a device. */
export type DeviceClass = 'desktop' | 'mobile' | 'tablet';

/** A device as the User-Agent names it. */
export interface Device {
  kind: DeviceClass;
  /** The browser family, `other` when it is not one of BROWSERS. */
  family: string;
  /** The major version of the browser, 0 when it is not given. */
  major: number;
}

/**
 * The browser families, tested in this order: Edge and Opera name Chrome
 * too, and Chrome names Safari.
 */
const BROWSERS: readonly (readonly [string, RegExp])[] = [
  ['edge', /\bEdg(?:e|A|iOS)?\/(\d+)/],
  ['opera', /\b(?:OPR|Opera)\/(\d+)/],
  ['samsung', /\bSamsungBrowser\/(\d+)/],
  ['firefox', /\b(?:Firefox|FxiOS)\/(\d+)/],
  ['chrome', /\b(?:Chrome|CriOS)\/(\d+)/],
  ['safari', /\bVersion\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari\//],
];

/** The class of the device of a User-Agent. */
export function deviceClass(agent: string): DeviceClass {
  if (/\b(?:iPad|Tablet)\b/.test(agent)) return 'tablet';
  if (/\bAndroid\b/.test(agent) && !/\bMobile\b/.test(agent)) return 'tablet';
  if (/\b(?:Mobi|Mobile|iPhone|iPod|Android)\b/.test(agent)) return 'mobile';
  return 'desktop';
}

/** The device of a User-Agent; a missing one is a desktop of no family. */
export function deviceOf(agent: string | undefined): Device {
  const text = agent ?? '';
  const kind = deviceClass(text);
  for (const [family, pattern] of BROWSERS) {
    const found = pattern.exec(text);
    if (found) return { kind, family, major: Number(found[1]) };
  }
  return { kind, family: 'other', major: 0 };
}

/** The keyed hash of a text: HMAC-SHA-256 with the salt, hexadecimal. */
export const keyed = (salt: Uint8Array, text: string): string =>
  createHmac('sha256', salt).update(text).digest('hex');

/** The marks of one request: the hashes the watch keeps. */
export interface Marks {
  session: string;
  address: string;
  device: string;
  version: string;
}

/**
 * The hashes of a request: its session token, its address and its device
 * (class and family; with the major version for `version`). Each kind has
 * its own prefix, so equal texts of two kinds give different hashes.
 */
export function marksOf(
  salt: Uint8Array,
  token: string,
  address: string,
  agent: string | undefined,
): Marks {
  const { kind, family, major } = deviceOf(agent);
  return {
    session: keyed(salt, `session:${token}`),
    address: keyed(salt, `address:${address}`),
    device: keyed(salt, `device:${kind}:${family}`),
    version: keyed(salt, `version:${kind}:${family}:${major}`),
  };
}

/**
 * The private, loopback, link-local and shared IPv4 ranges: the first byte
 * and the range of the second.
 */
const PRIVATE_FOUR: readonly (readonly [number, number, number])[] = [
  [10, 0, 255],
  [127, 0, 255],
  [172, 16, 31],
  [192, 168, 168],
  [169, 254, 254],
  [100, 64, 127],
];

/**
 * Whether an address is private, local or a loopback: what a proxy that
 * hides the clients sends (#540). IPv4, IPv6 and IPv4 inside IPv6.
 */
export function isPrivateAddress(address: string): boolean {
  const text = address.toLowerCase().replace(/^::ffff:/, '');
  const four = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(text);
  if (!four) return text === '::1' || /^f[cd]|^fe[89ab]/.test(text);
  const [first, second] = [Number(four[1]), Number(four[2])];
  return PRIVATE_FOUR.some(
    ([byte, low, high]) => first === byte && second >= low && second <= high,
  );
}
