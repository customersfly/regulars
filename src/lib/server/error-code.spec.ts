import { DrizzleQueryError } from 'drizzle-orm/errors';
import { expect, it } from 'vitest';
import { makeCustomer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { errorCode } from './error-code.ts';

test('a refused write is its code and constraint, never the row or the SQL', async ({
  db: _db,
}) => {
  const place = await makeRestaurant();
  const { email } = await makeCustomer(place);
  const thrown = await makeCustomer(place, { email }).catch((e: unknown) => e);
  expect(errorCode(thrown)).toBe('23505 (customer_restaurant_email_uq)');
});

const circular = new Error('went round');
circular.cause = new Error('and round', { cause: circular });

it.each([
  [
    'a query that lost its connection says so, never its parameters',
    new DrizzleQueryError(
      'select $1',
      ['rita@example.com'],
      new Error('Connection terminated unexpectedly'),
    ),
    'Error: Connection terminated unexpectedly',
  ],
  ['a circle of causes ends', circular, 'Error: and round'],
  [
    'any other error keeps its class and message, without the address or number in it',
    new TypeError('could not reach rita@example.com at +1 (617) 555-0100'),
    'TypeError: could not reach [address] at [number]',
  ],
  ['a thrown string is scrubbed too', 'refused rita@example.com', 'refused [address]'],
])('%s', (_, thrown, logged) => {
  expect(errorCode(thrown)).toBe(logged);
});
