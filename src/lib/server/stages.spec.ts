import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { makeMessage, makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { freshPass } from './pass';
import { countOwedTexts, dueFor } from './stages';

/**
 * The stage records' derived questions agree with each other: what the job
 * would select is what a text switch says it would reach. The job itself is
 * driven through `runSequence` in the sequence specs.
 */

const NOW = new Date('2026-07-22T12:00:00Z');
const DAYS = 86_400_000;

/** A guest four and a half days past an unused offer, on a restaurant with a review link. */
async function reminderOwed(restaurant = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    { googleReviewUrl: 'https://g.page/r/review', ...restaurant },
    { smsConsentAt: new Date() },
    { reminderChannels: 'both' }
  );
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    { issuedAt: new Date(NOW.getTime() - 4.5 * DAYS) }
  );
  return { rest, welcome, cust, off };
}

/** A guest who used their gift a day and a half ago. */
async function reviewOwed(restaurant = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    { googleReviewUrl: 'https://g.page/r/review', ...restaurant },
    { smsConsentAt: new Date() },
    { reviewChannels: 'both' }
  );
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    {
      issuedAt: new Date(NOW.getTime() - 6 * DAYS),
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    }
  );
  return { rest, welcome, cust, off };
}

describe('what a text switch says it would reach', () => {
  beforeEach(resetDb);

  it('is what the job would select, for the reminder and the review request', async () => {
    const reminder = await reminderOwed();
    const review = await reviewOwed();

    expect(await dueFor('reminder', NOW, freshPass())).toHaveLength(1);
    expect(
      await countOwedTexts(
        'reminder',
        { restaurantId: reminder.rest.id, campaignId: reminder.welcome.id },
        NOW
      )
    ).toBe(1);

    expect(await dueFor('review-request', NOW, freshPass())).toHaveLength(1);
    expect(
      await countOwedTexts(
        'review-request',
        { restaurantId: review.rest.id, campaignId: review.welcome.id },
        NOW
      )
    ).toBe(1);
  });

  it('leaves out a paused restaurant and the demo, as the job does', async () => {
    // The drift this record closed: the invite's count had these gates, the
    // reminder's and the review's did not.
    for (const restaurant of [{ pausedAt: new Date() }, { isDemo: true }]) {
      const reminder = await reminderOwed(restaurant);
      const review = await reviewOwed(restaurant);
      expect(
        await countOwedTexts(
          'reminder',
          { restaurantId: reminder.rest.id, campaignId: reminder.welcome.id },
          NOW
        )
      ).toBe(0);
      expect(
        await countOwedTexts(
          'review-request',
          { restaurantId: review.rest.id, campaignId: review.welcome.id },
          NOW
        )
      ).toBe(0);
    }
    expect(await dueFor('reminder', NOW, freshPass())).toHaveLength(0);
    expect(await dueFor('review-request', NOW, freshPass())).toHaveLength(0);
  });

  it('counts no review text where there is no review link to send', async () => {
    const review = await reviewOwed({ googleReviewUrl: null });
    expect(
      await countOwedTexts(
        'review-request',
        { restaurantId: review.rest.id, campaignId: review.welcome.id },
        NOW
      )
    ).toBe(0);
  });

  it('stops counting a guest once their text is written, in any state', async () => {
    const reminder = await reminderOwed();
    await makeMessage(
      {
        restaurantId: reminder.rest.id,
        customerId: reminder.cust.id,
        campaignId: reminder.welcome.id,
        offerId: reminder.off.id
      },
      { kind: 'reminder', channel: 'sms', status: 'failed' }
    );
    expect(
      await countOwedTexts(
        'reminder',
        { restaurantId: reminder.rest.id, campaignId: reminder.welcome.id },
        NOW
      )
    ).toBe(0);
  });
});
