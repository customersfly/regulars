import { expect, it } from 'vitest';
import { clientKey } from './client-address.ts';

it.each([
  ['IPv4 as is', '203.0.113.7', '203.0.113.7'],
  ['IPv6 to its /64', '2001:db8:aa:bb:1:2:3:4', '2001:db8:aa:bb::/64'],
  ['IPv6 shortened, with leading zeros', '2001:0db8:00aa::4', '2001:db8:aa:0::/64'],
  ['IPv4 mapped into IPv6', '::ffff:203.0.113.7', '203.0.113.7'],
  ['anything else unchanged', 'fe80::1%eth0', 'fe80::1%eth0'],
])('%s', (_, address, key) => {
  expect(clientKey(address)).toBe(key);
});
