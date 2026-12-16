/**
 * A ULID: 48 bits of time, 80 random bits, 26 characters. Used once per
 * install, as the device id Rot Report's records carry. It is a label, not a
 * secret, so ordinary randomness is enough.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(now: number = Date.now(), random: () => number = Math.random): string {
  let time = '';
  let t = Math.max(0, Math.floor(now));
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  let rest = '';
  for (let i = 0; i < 16; i++) rest += ALPHABET[Math.floor(random() * 32) % 32];
  return time + rest;
}

export function isUlid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value);
}
