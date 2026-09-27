import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeCustomer,
  makeMessage,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { campaign } from './db/schema';
import { upsertAutomation, findAutomation } from './automations';
import { signupSources, sourceCounts } from './partners';
import { DIRECT_SOURCE } from '$lib/constants';
import { referralPath, referralUrl } from '$lib/guest-links';
import type { Redemption } from '$lib/redemption';
import {
  REFERRAL_SOURCE,
  REFERRAL_SOURCE_ID,
  findReferrer,
  referralSignupPath,
  referralStats,
  rewardCapProblem,
  setRewardCap
} from './referrals';

describe('referral links', () => {
  it('spells the shared link and where it lands in one place each', () => {
    expect(referralPath('abc123')).toBe('/r/abc123');
    expect(referralUrl('https://customersfly.com', 'abc123')).toBe(
      'https://customersfly.com/r/abc123'
    );
    expect(referralSignupPath('lisas', 'abc123')).toBe('/lisas/vip?ref=abc123');
  });
});

describe('findReferrer', () => {
  beforeEach(resetDb);

  it('finds a code inside its own restaurant only, however it was typed', async () => {
    const rest = await makeRestaurant();
    const other = await makeRestaurant();
    const rita = await makeCustomer(rest.id, { name: 'Rita Referrer' });

    expect(await findReferrer(rest.id, ` ${rita.referralCode.toUpperCase()} `)).toEqual({
      id: rita.id,
      referralCode: rita.referralCode,
      firstName: 'Rita'
    });
    expect(await findReferrer(other.id, rita.referralCode)).toBeUndefined();
    expect(await findReferrer(rest.id, '')).toBeUndefined();
  });
});

describe('the reward limit', () => {
  beforeEach(resetDb);

  it('accepts whole numbers the column’s CHECK accepts, and nothing else', () => {
    expect(rewardCapProblem(1)).toBeNull();
    expect(rewardCapProblem(50)).toBeNull();
    for (const bad of [0, 51, 2.5, NaN, -1]) expect(rewardCapProblem(bad)).not.toBeNull();
  });

  it('writes the referral campaign of this restaurant alone', async () => {
    const rest = await makeRestaurant();
    const other = await makeRestaurant();
    await makeReferral(rest.id);
    const { campaign: theirs } = await makeReferral(other.id, { rewardCap: 5 });

    expect(await setRewardCap(rest.id, 9)).toBe(true);

    expect((await findAutomation(rest.id, 'referral'))?.rewardCap).toBe(9);
    const db = await testDb();
    const [untouched] = await db.select().from(campaign).where(eq(campaign.id, theirs.id));
    expect(untouched.rewardCap).toBe(5);
  });

  it('refuses a bad number, and a restaurant with no programme', async () => {
    const rest = await makeRestaurant();
    expect(await setRewardCap(rest.id, 3)).toBe(false);
    await makeReferral(rest.id);
    expect(await setRewardCap(rest.id, 0)).toBe(false);
  });
});

describe('upsertAutomation, for the referral programme', () => {
  beforeEach(resetDb);

  it('creates the programme switched off, once, with the reward it was given', async () => {
    const rest = await makeRestaurant();

    await upsertAutomation(rest.id, 'referral', { description: '$5 off $15' });
    await upsertAutomation(rest.id, 'referral', { description: '$5 off $15' });

    const found = await findAutomation(rest.id, 'referral');
    expect(found).toMatchObject({ status: 'draft', channels: 'both', description: '$5 off $15' });
    expect(found?.offers).toHaveLength(1);
    const db = await testDb();
    expect(await db.select().from(campaign).where(eq(campaign.restaurantId, rest.id))).toHaveLength(
      1
    );
  });
});

describe('referral figures', () => {
  beforeEach(resetDb);

  async function programme(redemption: Redemption = 'in-store') {
    const rest = await makeRestaurant({ redemption });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const { campaign: referral } = await makeReferral(rest.id);
    const rita = await makeCustomer(rest.id);
    return { rest, welcome, referral, rita };
  }

  it('counts guests invited, friends joined, and friends whose visit counts here', async () => {
    const { rest, welcome, referral, rita } = await programme('in-store');
    const ritaOffer = await makeOffer(
      { restaurantId: rest.id, customerId: rita.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    // Both channels of one invite are one guest invited; a failed one is none.
    for (const over of [{ channel: 'email' }, { channel: 'sms' }]) {
      await makeMessage(
        {
          restaurantId: rest.id,
          customerId: rita.id,
          campaignId: referral.id,
          offerId: ritaOffer.id
        },
        { kind: 'referral-invite', ...over }
      );
    }

    const used = await makeCustomer(rest.id, { referredByCustomerId: rita.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: used.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    // A click is not a visit at an in-store restaurant.
    const clicked = await makeCustomer(rest.id, { referredByCustomerId: rita.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: clicked.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    expect(await referralStats(rest.id, referral.id, welcome.id)).toEqual({
      invited: 1,
      joined: 2,
      qualified: 1
    });
  });

  it('lists referred signups as their own source, even with no partner codes', async () => {
    const { rest, welcome, rita } = await programme();
    const friend = await makeCustomer(rest.id, { referredByCustomerId: rita.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: friend.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    const counts = await sourceCounts(rest.id, welcome.id, 'both');
    expect(counts.get(REFERRAL_SOURCE_ID)).toEqual({ signups: 1, used: 1 });
    expect(counts.get(null)).toEqual({ signups: 1, used: 0 });

    const sources = await signupSources({
      restaurantId: rest.id,
      timezone: rest.timezone,
      redemption: 'both',
      welcomeCampaignId: welcome.id
    });
    expect(sources.map((s) => [s.id, s.name])).toEqual([
      [null, DIRECT_SOURCE],
      [REFERRAL_SOURCE_ID, REFERRAL_SOURCE]
    ]);
  });
});
