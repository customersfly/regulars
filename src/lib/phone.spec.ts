import { expect, it } from 'vitest';
import { toE164 } from './phone.ts';

it.each([
  ['(212) 555-0100', '+12125550100'],
  ['1 (212) 555-0100', '+12125550100'],
  ['+1 212 555 0100', '+12125550100'],
  // Elsewhere only the shape is checked: a wrong guess means no texts, the safe direction.
  ['+44 20 7946 0958', '+442079460958'],
])('normalises %s to E.164', (raw, e164) => {
  expect(toE164(raw)).toBe(e164);
});

it.each([
  ['5550100', 'too few digits'],
  ['2121550100', 'an exchange starting with 1'],
  // The plus is no way past the rule the same digits fail without it.
  ['+11125550100', 'a +1 area code starting with 1'],
  ['+0123456789', 'a country code starting with 0'],
  [null, 'no phone at all'],
])('refuses %s (%s)', (raw, _reason) => {
  expect(toE164(raw)).toBeNull();
});
