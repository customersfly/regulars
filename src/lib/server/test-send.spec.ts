import { count } from 'drizzle-orm';
import { expect } from 'vitest';
import { emailsTo } from '../../tests/support/providers.ts';
import { makeRestaurant, makeTemplate } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { message, offer } from './db/schema.ts';
import { sendTestEmail, TESTS_PER_DAY } from './test-send.ts';

const ORIGIN = 'https://regulars.example';
const DRAFT = {
  channels: 'both',
  subject: 'Quiet Tuesdays are back',
  body: 'House wine with any main.',
  templateId: '',
} as const;

test('mails the draft as it stands, with a sample gift link, and records no guest send', async ({
  email,
}) => {
  const r = await makeRestaurant();
  const gift = await makeTemplate(r, { description: 'A glass of house wine', promoCode: 'WINE' });

  expect(
    await sendTestEmail(r, { ...DRAFT, templateId: gift.id }, 'me@example.test', ORIGIN),
  ).toEqual({ status: 'sent' });

  expect(email.sendEmail).toHaveBeenCalledTimes(1);
  const [sent] = emailsTo('me@example.test');
  expect(sent.subject).toBe('Test: Quiet Tuesdays are back');
  expect(sent.text).toContain('A glass of house wine');
  expect(sent.text).toContain(`${ORIGIN}/go/sample`);
  expect(sent.headers).toBeUndefined();
  const [{ messages }] = await db().select({ messages: count() }).from(message);
  const [{ offers }] = await db().select({ offers: count() }).from(offer);
  expect([messages, offers]).toEqual([0, 0]);
});

test('refuses a text-only campaign and a draft with no email yet, sending nothing', async ({
  email,
}) => {
  const r = await makeRestaurant();
  expect(await sendTestEmail(r, { ...DRAFT, channels: 'sms' }, 'me@example.test', ORIGIN)).toEqual({
    status: 'refused',
    reason: 'text-only',
  });
  expect(await sendTestEmail(r, { ...DRAFT, body: '  ' }, 'me@example.test', ORIGIN)).toEqual({
    status: 'refused',
    reason: 'incomplete',
  });
  expect(email.sendEmail).not.toHaveBeenCalled();
});

test('refuses a draft whose gift was retired, and spends none of the day’s tests', async ({
  email,
}) => {
  const r = await makeRestaurant();
  const gift = await makeTemplate(r, { retiredAt: new Date() });

  for (let i = 0; i <= TESTS_PER_DAY; i++) {
    expect(
      await sendTestEmail(r, { ...DRAFT, templateId: gift.id }, 'me@example.test', ORIGIN),
    ).toEqual({ status: 'refused', reason: 'gift-retired' });
  }
  expect(email.sendEmail).not.toHaveBeenCalled();
});

test(`allows ${TESTS_PER_DAY} tests a day per restaurant`, async ({ email }) => {
  const [r, other] = [await makeRestaurant(), await makeRestaurant()];
  for (let i = 0; i < TESTS_PER_DAY; i++) await sendTestEmail(r, DRAFT, 'me@example.test', ORIGIN);

  expect(await sendTestEmail(r, DRAFT, 'me@example.test', ORIGIN)).toEqual({
    status: 'refused',
    reason: 'limit',
  });
  expect(await sendTestEmail(other, DRAFT, 'me@example.test', ORIGIN)).toEqual({ status: 'sent' });
  expect(email.sendEmail).toHaveBeenCalledTimes(TESTS_PER_DAY + 1);
});
