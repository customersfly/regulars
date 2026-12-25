import { expect, it } from 'vitest';
import { errorCode } from './error-code.ts';

it.each([
  [
    'a database error is its code and constraint, never its detail',
    Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'customer_email_idx',
      detail: 'Key (email)=(rita@example.com) already exists.',
    }),
    '23505 (customer_email_idx)',
  ],
  [
    'any other error keeps its class and message, without the address or number in it',
    new TypeError('could not reach rita@example.com at +1 (617) 555-0100'),
    'TypeError: could not reach [address] at [number]',
  ],
  ['a thrown string is scrubbed too', 'refused rita@example.com', 'refused [address]'],
])('%s', (_, thrown, logged) => {
  expect(errorCode(thrown)).toBe(logged);
});
