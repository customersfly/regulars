import { expect, it } from 'vitest';
import { routePattern } from './route-pattern';

it.each([
  ['/(site)/admin/restaurants/[id]', '/admin/restaurants/[id]'],
  ['/(site)', '/'],
  ['/(guest)/[slug]/vip', '/[slug]/vip'],
  ['/api/resend', '/api/resend'],
  [null, '']
])('reads %s as %s', (routeId, pattern) => {
  expect(routePattern(routeId)).toBe(pattern);
});
