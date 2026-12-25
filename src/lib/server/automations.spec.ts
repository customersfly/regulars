import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { DAY_MS as DAY } from '#lib/wall-clock.js';
import {
  makeCustomer,
  makeMessage,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  ensureAutomations,
  listAutomations,
  setRewardCap,
  switchAutomation,
  switchTexts,
  textSwitchCount,
} from './automations.ts';
import { db } from './db/index.ts';
import { campaign } from './db/schema.ts';
import { runFollowUps } from './sequence.ts';

// The owner's automation switches, and the text-switch count read from the stage records.

const NOW = new Date('2026-07-22T16:00:00Z');

async function restaurant(values: Parameters<typeof makeRestaurant>[0] = {}) {
  const r = await makeRestaurant({ googleReviewUrl: 'https://g.page/r/review', ...values });
  await ensureAutomations(r.id, { welcome: { description: 'A free tiramisu', promoCode: null } });
  const automations = await listAutomations(r.id);
  const of = (type: string) => automations.find((a) => a.type === type)!;
  return { r, welcome: of('welcome'), birthday: of('birthday'), referral: of('referral') };
}

test('lists each automation with its state and only the stage switches that follow it', async ({
  db: _db,
}) => {
  const { welcome, birthday, referral } = await restaurant();

  expect(welcome).toMatchObject({
    active: true,
    canSwitchOff: false,
    channels: 'both',
    reminderChannels: 'email',
    reviewChannels: 'both',
    rewardCap: null,
    gifts: [{ description: 'A free tiramisu' }],
  });
  expect(birthday).toMatchObject({ reminderChannels: 'email', reviewChannels: null });
  expect(referral).toMatchObject({ active: false, rewardCap: 5, reviewChannels: null });
});

test('switches post the state asked for, never a flip', async ({ db: _db }) => {
  const { r } = await restaurant();

  expect(await switchAutomation(r.id, 'referral', true)).toEqual({ ok: true, active: true });
  expect(await switchAutomation(r.id, 'referral', true)).toEqual({ ok: true, active: true });
  expect(await switchAutomation(r.id, 'welcome', false)).toEqual({
    ok: false,
    reason: 'always-on',
  });
  expect(await switchTexts(r.id, 'welcome', 'reminderChannels', true)).toEqual({
    ok: true,
    texts: true,
  });
  expect(await switchTexts(r.id, 'welcome', 'reminderChannels', true)).toEqual({
    ok: true,
    texts: true,
  });
  expect(await switchTexts(r.id, 'birthday', 'reviewChannels', true)).toEqual({
    ok: false,
    reason: 'no-such-switch',
  });
  await db().update(campaign).set({ channels: 'sms' }).where(eq(campaign.restaurantId, r.id));
  expect(await switchTexts(r.id, 'birthday', 'channels', false)).toEqual({
    ok: false,
    reason: 'text-only',
  });
  expect(await setRewardCap(r.id, 51)).toBe(false);
  expect(await setRewardCap(r.id, 12)).toBe(true);

  const states = await listAutomations(r.id);
  expect(states.map((a) => [a.type, a.active, a.reminderChannels, a.rewardCap])).toEqual([
    ['welcome', true, 'both', null],
    ['birthday', true, 'email', null],
    ['referral', true, 'email', 12],
  ]);
});

test('counts exactly the guests the next run then texts', async ({ db: _db, sms }) => {
  const { r, welcome } = await restaurant();
  const reminded = await makeCustomer(r, { smsConsentAt: new Date() });
  const offer = await makeOffer(
    reminded,
    { id: welcome.campaignId },
    {
      issuedAt: new Date(NOW.getTime() - 4.5 * DAY),
    },
  );
  await makeOfferItems(offer, [{ description: 'A free tiramisu' }]);
  // Already texted (a failed row counts): no longer owed.
  const texted = await makeCustomer(r, { smsConsentAt: new Date() });
  const old = await makeOffer(
    texted,
    { id: welcome.campaignId },
    {
      issuedAt: new Date(NOW.getTime() - 4.5 * DAY),
    },
  );
  await makeMessage(
    texted,
    { id: welcome.campaignId },
    {
      offerId: old.id,
      kind: 'reminder',
      channel: 'sms',
      status: 'failed',
      recipient: texted.phone,
    },
  );

  const count = await textSwitchCount(r.id, 'welcome', 'reminderChannels', NOW);
  expect(count).toBe(1);
  expect(await textSwitchCount(r.id, 'welcome', 'channels', NOW)).toBe(0);

  await switchTexts(r.id, 'welcome', 'reminderChannels', true);
  await runFollowUps({
    now: NOW,
    origin: 'https://regulars.example',
    deadline: Date.now() + 60_000,
  });

  expect(sms.sendSms).toHaveBeenCalledTimes(count);
  expect(await textSwitchCount(r.id, 'welcome', 'reminderChannels', NOW)).toBe(0);
});
