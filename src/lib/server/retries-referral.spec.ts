import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import {
  FIRST_PAGE,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeRun,
  makeWelcome
} from '../../tests/support/seed';
import { campaign, offerTemplate } from './db/schema';
import { rewardRunKey } from './referral-rewards';
import { listFailedSends, retryMessage } from './retries';

const ORIGIN = 'https://test.local';

// The two referral messages on the admin retry path: each re-renders its own
// copy, and the programme's off switch stops both.

async function setup() {
  const rest = await makeRestaurant();
  const { campaign: welcome } = await makeWelcome(rest.id);
  const { campaign: referral, template } = await makeReferral(rest.id);
  const guest = await makeCustomer(rest.id, { name: 'Rita Referrer' });
  return { rest, welcome, referral, template, guest };
}

/** A failed invite about the guest's redeemed welcome offer, ledgered under the programme. */
async function failedInvite(scope: Awaited<ReturnType<typeof setup>>) {
  const off = await makeOffer(
    { restaurantId: scope.rest.id, customerId: scope.guest.id, campaignId: scope.welcome.id },
    { redeemedAt: new Date() }
  );
  return makeMessage(
    {
      restaurantId: scope.rest.id,
      customerId: scope.guest.id,
      campaignId: scope.referral.id,
      offerId: off.id,
      recipient: scope.guest.email
    },
    { kind: 'referral-invite', status: 'failed', error: 'connection reset' }
  );
}

/** A failed reward email: a run of one, keyed on the friend, with the reward offer behind it. */
async function failedReward(scope: Awaited<ReturnType<typeof setup>>) {
  const friend = await makeCustomer(scope.rest.id, {
    name: 'Alex Friend',
    referredByCustomerId: scope.guest.id
  });
  const run = await makeRun(scope.referral.id, {
    status: 'done',
    plannedRecipients: 1,
    runKey: rewardRunKey(scope.guest.id, friend.id)
  });
  const off = await makeOffer({
    restaurantId: scope.rest.id,
    customerId: scope.guest.id,
    campaignId: scope.referral.id,
    runId: run.id
  });
  return makeMessage(
    {
      restaurantId: scope.rest.id,
      customerId: scope.guest.id,
      campaignId: scope.referral.id,
      offerId: off.id,
      runId: run.id,
      recipient: scope.guest.email
    },
    { kind: 'initial', status: 'failed', error: 'connection reset' }
  );
}

async function lastMail() {
  const { sendEmail } = await emailSpy();
  return sendEmail.mock.calls.at(-1)![1];
}

describe('retrying the referral messages', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('re-sends an invite with the guest’s link and the reward as it reads today', async () => {
    const scope = await setup();
    const row = await failedInvite(scope);

    expect(await retryMessage(scope.rest.id, row.id, ORIGIN)).toEqual({ ok: true });

    const mail = await lastMail();
    expect(mail.text).toContain(`${ORIGIN}/r/${scope.guest.referralCode}`);
    expect(mail.text).toContain('$5 off $15');
  });

  it('re-sends a reward as a reward, naming the friend, not as a welcome', async () => {
    const scope = await setup();
    const row = await failedReward(scope);

    expect(await retryMessage(scope.rest.id, row.id, ORIGIN)).toEqual({ ok: true });

    const mail = await lastMail();
    expect(mail.subject).toBe(`Your thank-you from ${scope.rest.name}`);
    expect(mail.text).toContain('Alex joined');
    expect(mail.text).toContain(`${ORIGIN}/go/`);
  });

  it('refuses both once the owner switches the programme off', async () => {
    const scope = await setup();
    const invite = await failedInvite(scope);
    const reward = await failedReward(scope);
    const db = await testDb();
    await db.update(campaign).set({ status: 'draft' }).where(eq(campaign.id, scope.referral.id));

    const listed = await listFailedSends(scope.rest.id, FIRST_PAGE);
    expect(listed.rows.map((r) => r.blockedReason)).toEqual(['cancelled', 'cancelled']);
    for (const row of [invite, reward]) {
      expect(await retryMessage(scope.rest.id, row.id, ORIGIN)).toEqual({
        ok: false,
        reason: 'cancelled'
      });
    }
  });

  it('greys out an invite with no reward left to promise', async () => {
    const scope = await setup();
    const row = await failedInvite(scope);
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.id, scope.template.id));

    const listed = await listFailedSends(scope.rest.id, FIRST_PAGE);
    expect(listed.rows.find((r) => r.id === row.id)?.blockedReason).toBe('offer-missing');
  });

  it('labels an invite as its own kind on the worklist', async () => {
    const scope = await setup();
    await failedInvite(scope);

    const listed = await listFailedSends(scope.rest.id, FIRST_PAGE);
    expect(listed.rows[0]).toMatchObject({ kind: 'referral-invite', blockedReason: null });
  });
});
