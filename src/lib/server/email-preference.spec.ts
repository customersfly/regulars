import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { resubscribeUrl, UNSUBSCRIBE_PATH } from '#lib/guest-links.js';
import { makeCustomer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer } from './db/schema.ts';
import {
  confirmResubscribe,
  resubscribe,
  subscriptionFor,
  unsubscribe,
} from './email-preference.ts';

const ORIGIN = 'https://regulars.example';
const read = async (id: string) =>
  (await db().select().from(customer).where(eq(customer.id, id)))[0];

test('unsubscribing keeps the first opt-out; resubscribing is fresh consent, once', async ({
  db: _db,
}) => {
  const guest = await makeCustomer(await makeRestaurant(), {
    emailConsentAt: new Date('2026-01-01'),
  });

  await unsubscribe(guest.unsubscribeToken);
  const first = (await read(guest.id)).emailOptedOutAt;
  expect(first).not.toBeNull();
  await unsubscribe(guest.unsubscribeToken);
  expect((await read(guest.id)).emailOptedOutAt).toEqual(first);

  await resubscribe(guest.unsubscribeToken);
  const back = await read(guest.id);
  expect(back.emailOptedOutAt).toBeNull();
  expect(back.emailConsentAt.getTime()).toBeGreaterThan(guest.emailConsentAt.getTime());
  // A replayed click on a subscribed guest moves nothing.
  await resubscribe(guest.unsubscribeToken);
  expect((await read(guest.id)).emailConsentAt).toEqual(back.emailConsentAt);
});

test('a link opens its own guest, and an unknown or missing token is a 404', async ({
  db: _db,
}) => {
  const guest = await makeCustomer(await makeRestaurant());
  const { unsubscribeToken: token } = guest;
  expect(await subscriptionFor(token)).toMatchObject({ subscribed: true, token });
  await expect(subscriptionFor('nobody')).rejects.toMatchObject({ status: 404 });
  await expect(subscriptionFor('')).rejects.toMatchObject({ status: 404 });
});

test('the confirmation carries the way back and no unsubscribe link', async ({ email }) => {
  const r = await makeRestaurant();
  const guest = await makeCustomer(r, { emailOptedOutAt: new Date() });

  expect(await confirmResubscribe(guest, r, ORIGIN)).toBe(true);
  const [sent] = email.sendEmail.mock.calls[0];
  expect(sent.to).toBe(guest.email);
  expect(sent.text).toContain(resubscribeUrl(ORIGIN, guest.unsubscribeToken));
  expect(sent.html).not.toContain(UNSUBSCRIBE_PATH);
  expect(sent.headers).toBeUndefined();
});
