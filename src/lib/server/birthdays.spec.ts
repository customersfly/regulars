import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { emailsTo } from '../../tests/support/providers.ts';
import { test } from '../../tests/support/test.ts';
import { runBirthdays } from './birthdays.ts';
import { db } from './db/index.ts';
import { campaignRun, customer, offer } from './db/schema.ts';

// The hourly birthday pass: restaurant-local dates, the 9am start, Feb 29, once a year.

const ORIGIN = 'https://regulars.example';
const run = (at: string) =>
  runBirthdays({ now: new Date(at), origin: ORIGIN, deadline: Date.now() + 60_000 });

async function scene(timezone = 'UTC', birthday = { month: 7, day: 30 }) {
  const restaurant = await makeRestaurant({ timezone });
  const birthdays = await makeCampaign(restaurant, { type: 'birthday' });
  await makeTemplate(restaurant, { campaignId: birthdays.id, description: 'A birthday dessert' });
  const guest = await makeCustomer(restaurant, {
    birthdayMonth: birthday.month,
    birthdayDay: birthday.day,
  });
  return { restaurant, guest };
}

describe('runBirthdays', () => {
  test('goes by the restaurant’s own date, from 9am there', async ({ email: _email }) => {
    // 14:00 UTC on Jul 30 is 07:00 in Los Angeles: too early. 17:00 UTC is 10:00 there.
    const { guest } = await scene('America/Los_Angeles');

    expect(await run('2026-07-30T14:00:00Z')).toMatchObject({ due: 0, sent: 0 });
    expect(await run('2026-07-30T17:00:00Z')).toMatchObject({ due: 1, sent: 1 });
    // 05:00 UTC on Jul 31 is still Jul 30 in Los Angeles; the day's run is done.
    expect(await run('2026-07-31T05:00:00Z')).toMatchObject({ sent: 0 });
    expect(emailsTo(guest.email)).toHaveLength(1);
  });

  test('reaches a Feb 29 birthday on Feb 29, which only a leap year has', async ({
    email: _email,
  }) => {
    const { guest } = await scene('UTC', { month: 2, day: 29 });

    expect(await run('2027-02-28T12:00:00Z')).toMatchObject({ sent: 0 });
    expect(await run('2028-02-29T12:00:00Z')).toMatchObject({ sent: 1 });
    expect(emailsTo(guest.email)).toHaveLength(1);
  });

  test('gives one birthday offer a year, even if the date moves, and comes back next year', async ({
    email: _email,
  }) => {
    const { guest } = await scene();

    await run('2026-07-30T12:00:00Z');
    await db().update(customer).set({ birthdayDay: 31 }).where(eq(customer.id, guest.id));
    expect(await run('2026-07-31T12:00:00Z')).toMatchObject({ due: 1, sent: 0 });
    expect(await run('2027-07-31T12:00:00Z')).toMatchObject({ sent: 1 });

    expect(emailsTo(guest.email)).toHaveLength(2);
    expect(await db().select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(2);
    // One run per local day; the earlier day closed when the next opened.
    const runs = await db().select().from(campaignRun);
    expect(runs.map((r) => r.status).sort()).toEqual(['done', 'done', 'done']);
  });
});
