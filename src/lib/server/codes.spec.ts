import { expect, it } from 'vitest';
import { generateToken } from './codes.ts';

it('makes 32 URL-safe characters with no padding: it goes straight into /go/{token}', () => {
  expect(generateToken()).toMatch(/^[A-Za-z0-9_-]{32}$/);
});
