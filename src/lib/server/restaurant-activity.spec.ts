import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { customer } from './db/schema';
import { restaurantActivity } from './restaurant-activity';

describe('restaurantActivity', () => {
  beforeEach(resetDb);

  it('leaves a restaurant with no guests out of the map entirely', async () => {
    await makeRestaurant();

    // Absent rather than zeroed: the caller's `?? EMPTY_ACTIVITY` is load-bearing.
    expect((await restaurantActivity()).size).toBe(0);
  });

  it('counts signups and link clicks, and dates the newest signup', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const first = await makeCustomer(rest.id);
    const second = await makeCustomer(rest.id);

    await makeOffer(
      { restaurantId: rest.id, customerId: first.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: second.id, campaignId: campaign.id });

    const activity = (await restaurantActivity()).get(rest.id);

    expect(activity).toMatchObject({ vips: 2, clicks: 1 });
    expect(activity?.lastSignupAgeSeconds).toBeLessThan(60);
  });

  it('keeps each restaurant’s numbers to itself', async () => {
    const busy = await makeRestaurant();
    const quiet = await makeRestaurant();
    const { campaign } = await makeWelcome(busy.id);
    const guest = await makeCustomer(busy.id);
    await makeOffer(
      { restaurantId: busy.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    await makeCustomer(quiet.id);

    const activity = await restaurantActivity();

    expect(activity.get(busy.id)).toMatchObject({ vips: 1, clicks: 1 });
    expect(activity.get(quiet.id)).toMatchObject({ vips: 1, clicks: 0 });
  });

  it('does not count an offer whose link was never used', async () => {
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id });

    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ vips: 1, clicks: 0 });
  });

  it('gives a seven-day signup series, zero-filled, with today last', async () => {
    // UTC so "three days ago" is exactly 72 hours; a DST zone flakes twice a year.
    const rest = await makeRestaurant({ timezone: 'UTC' });
    const now = new Date();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { createdAt: daysFromNow(-3, now) });
    await makeCustomer(rest.id, { createdAt: daysFromNow(-3, now) });

    const activity = (await restaurantActivity(now)).get(rest.id);

    // Index 6 is today, index 0 is six days back.
    expect(activity?.signupDays).toEqual([0, 0, 0, 2, 0, 0, 1]);
  });

  it('keeps a restaurant whose last signup predates the window, with a flat week', async () => {
    const rest = await makeRestaurant({ timezone: 'UTC' });
    const now = new Date();
    await makeCustomer(rest.id, { createdAt: daysFromNow(-20, now) });

    const activity = (await restaurantActivity(now)).get(rest.id);

    expect(activity).toMatchObject({ vips: 1, signupDays: [0, 0, 0, 0, 0, 0, 0] });
  });

  it('buckets a signup by the restaurant’s own local day, not by UTC', async () => {
    // 02:00 UTC is the previous evening in New York.
    const now = new Date('2026-08-30T12:00:00Z');
    const dinner = new Date('2026-08-30T02:00:00Z');

    const utc = await makeRestaurant({ timezone: 'UTC' });
    const newYork = await makeRestaurant({ timezone: 'America/New_York' });
    await makeCustomer(utc.id, { createdAt: dinner });
    await makeCustomer(newYork.id, { createdAt: dinner });

    const activity = await restaurantActivity(now);

    expect(activity.get(utc.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(activity.get(newYork.id)?.signupDays).toEqual([0, 0, 0, 0, 0, 1, 0]);
  });

  it('drops a restaurant entirely once its guests are deleted', async () => {
    // `offer.customerId` cascades, so there is no restaurant holding clicks but no guests.
    const rest = await makeRestaurant();
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    expect((await restaurantActivity()).get(rest.id)).toMatchObject({ clicks: 1 });

    const db = await testDb();
    await db.delete(customer);

    expect((await restaurantActivity()).has(rest.id)).toBe(false);
  });
});
