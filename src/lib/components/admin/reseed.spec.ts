import { expect, it } from 'vitest';
import { reseed } from './reseed.ts';

it('settles the sent fields on what was stored and keeps one typed in since', () => {
  const fields = {
    slug: 'luigis',
    name: ' Luigi’s ',
    orderingPhone: '617 555 0142',
    address: '1 Main',
  };
  const sent = { ...fields };
  fields.address = '1 Main Street';
  reseed(fields, sent, { name: 'Luigi’s', orderingPhone: '(617) 555-0142', address: '1 Main' });
  expect(fields).toEqual({
    slug: 'luigis',
    name: 'Luigi’s',
    orderingPhone: '(617) 555-0142',
    address: '1 Main Street',
  });
});
