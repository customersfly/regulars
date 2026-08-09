import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { effectiveAvgCheck, MIN_DERIVED_CHECKS } from './avg-check';

/**
 * What an unrecorded redemption is worth, and where that figure came from.
 *
 * The provenance is as much the subject here as the number: the dashboard says
 * something different about a figure the owner gave us than about one we
 * inferred from their receipts, and it decides which from `source`.
 */

beforeEach(resetDb);

/** Records `cents` against a fresh guest, or a redemption with no check when null. */
async function check(restId: string, campaignId: string, cents: number | null) {
  const cust = await makeCustomer(restId);
  return makeOffer(
    { restaurantId: restId, customerId: cust.id, campaignId },
    { redeemedAt: new Date(), checkAmountCents: cents }
  );
}

describe('when the restaurant has an average check on file', () => {
  it('uses it, and does not look at the recorded checks at all', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 5000 });
    const { campaign } = await makeWelcome(rest.id);
    // Wildly off the configured figure: if the sample were consulted the number
    // below would not be 5000.
    for (const cents of [100, 200, 300, 400]) await check(rest.id, campaign.id, cents);

    expect(await effectiveAvgCheck(rest)).toEqual({
      cents: 5000,
      source: 'configured',
      sampleSize: 0
    });
  });
});

describe('when it does not', () => {
  it('averages the restaurant’s own recorded checks', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign } = await makeWelcome(rest.id);
    for (const cents of [1000, 2000, 6000]) await check(rest.id, campaign.id, cents);

    expect(await effectiveAvgCheck(rest)).toEqual({
      cents: 3000,
      source: 'recorded',
      sampleSize: 3
    });
  });

  it('rounds to the cent rather than returning a fraction of one', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign } = await makeWelcome(rest.id);
    // 3334.33…, which as a float would render as a price nobody has ever paid.
    for (const cents of [1000, 2000, 7003]) await check(rest.id, campaign.id, cents);

    const avg = await effectiveAvgCheck(rest);
    expect(avg.cents).toBe(3334);
    expect(Number.isInteger(avg.cents)).toBe(true);
  });

  it('ignores redemptions nobody recorded a check for', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign } = await makeWelcome(rest.id);
    for (const cents of [3000, 3000, 3000]) await check(rest.id, campaign.id, cents);
    // The very rows the average exists to value. Counting them as zero would
    // drag the estimate toward nothing, which is the bug this replaces.
    for (let i = 0; i < 5; i++) await check(rest.id, campaign.id, null);

    expect(await effectiveAvgCheck(rest)).toMatchObject({ cents: 3000, sampleSize: 3 });
  });

  it('refuses to derive one from too small a sample', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign } = await makeWelcome(rest.id);
    for (let i = 0; i < MIN_DERIVED_CHECKS - 1; i++) await check(rest.id, campaign.id, 900);

    // Not `cents: 900`: one or two checks is an anecdote, and an estimate built
    // on it would swing by multiples as the next one arrived.
    expect(await effectiveAvgCheck(rest)).toEqual({
      cents: 0,
      source: 'none',
      sampleSize: MIN_DERIVED_CHECKS - 1
    });
  });

  it('reports none, not zero-with-a-source, when there is nothing at all', async () => {
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    expect(await effectiveAvgCheck(rest)).toEqual({ cents: 0, source: 'none', sampleSize: 0 });
  });

  it('samples the whole restaurant, not one campaign', async () => {
    // The totals on the dashboard are scoped to the welcome campaign; this is
    // not. A restaurant whose checks came in through broadcasts still has an
    // average check, and scoping the sample would hide it.
    const rest = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    await check(rest.id, welcome.id, 2000);
    for (const cents of [4000, 4000, 4000]) await check(rest.id, broadcast.id, cents);

    expect(await effectiveAvgCheck(rest)).toMatchObject({ cents: 3500, sampleSize: 4 });
  });

  it('excludes another restaurant’s checks', async () => {
    const mine = await makeRestaurant({ avgCheckCents: 0 });
    const theirs = await makeRestaurant({ avgCheckCents: 0 });
    const { campaign } = await makeWelcome(theirs.id);
    for (const cents of [9000, 9000, 9000]) await check(theirs.id, campaign.id, cents);

    expect(await effectiveAvgCheck(mine)).toMatchObject({ source: 'none', sampleSize: 0 });
  });
});
