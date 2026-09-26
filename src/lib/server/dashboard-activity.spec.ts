import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { ACTIVITY_LIMIT } from '$lib/dashboard/activity';
import { reviewCountEntry } from './db/schema';
import { ownerActivity } from './dashboard-activity';

beforeEach(resetDb);

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

async function addReading(restaurantId: string, count: number, createdAt: Date) {
  const db = await testDb();
  await db
    .insert(reviewCountEntry)
    .values({ restaurantId, count, rating: 4.5, source: 'places', createdAt });
}

describe('ownerActivity', () => {
  it('names where each signup came from', async () => {
    const rest = await makeRestaurant();
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    const friend = await makeCustomer(rest.id, { name: 'Ada', createdAt: minutesAgo(30) });
    await makeCustomer(rest.id, { name: 'Ben', partnerId: barber.id, createdAt: minutesAgo(20) });
    await makeCustomer(rest.id, {
      name: 'Cy',
      referredByCustomerId: friend.id,
      createdAt: minutesAgo(10)
    });

    const items = await ownerActivity(rest);

    expect(items.map((i) => [i.kind, i.detail])).toEqual([
      ['signup', 'Cy, referred by Ada'],
      ['signup', 'Ben, from Main Street Barber'],
      ['signup', 'Ada, from the table card']
    ]);
    expect(items[0]).toMatchObject({ title: 'New VIP signup', age: '10 minutes ago' });
  });

  it('reports a tap and an in-store redemption with the gift chosen, newest first', async () => {
    const rest = await makeRestaurant({ redemption: 'both' });
    const { campaign } = await makeWelcome(rest.id);
    const guest = await makeCustomer(rest.id, { name: 'Dee', createdAt: minutesAgo(90) });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: campaign.id },
      { description: 'A free tiramisù', clickedAt: minutesAgo(60), redeemedAt: minutesAgo(5) }
    );

    const items = await ownerActivity(rest);

    expect(items.map((i) => [i.kind, i.title, i.detail])).toEqual([
      ['redemption', 'Gift shown in store', 'A free tiramisù · Dee'],
      ['click', 'Offer link tapped', 'A free tiramisù · Dee'],
      ['signup', 'New VIP signup', 'Dee, from the table card']
    ]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('reports only the review readings that moved, against the one before', async () => {
    const rest = await makeRestaurant();
    await addReading(rest.id, 40, minutesAgo(300));
    await addReading(rest.id, 40, minutesAgo(200));
    await addReading(rest.id, 42, minutesAgo(100));
    await addReading(rest.id, 43, minutesAgo(50));

    const items = await ownerActivity(rest);

    expect(items.map((i) => [i.title, i.detail])).toEqual([
      ['New Google review', 'Count 43, up from 42'],
      ['2 new Google reviews', 'Count 42, up from 40']
    ]);
  });

  it('keeps the newest six across every kind', async () => {
    const rest = await makeRestaurant();
    for (let i = 0; i < 9; i++) {
      await makeCustomer(rest.id, { name: `Guest ${i}`, createdAt: minutesAgo(100 - i) });
    }
    await addReading(rest.id, 10, minutesAgo(500));
    await addReading(rest.id, 11, minutesAgo(1));

    const items = await ownerActivity(rest);

    expect(items).toHaveLength(ACTIVITY_LIMIT);
    // The review, then the five newest of nine signups: guests 8 down to 4.
    expect(items[0].kind).toBe('review');
    expect(items.slice(1).map((i) => i.detail.split(',')[0])).toEqual([
      'Guest 8',
      'Guest 7',
      'Guest 6',
      'Guest 5',
      'Guest 4'
    ]);
  });

  it('is empty for a restaurant with nothing yet, and never reads another', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id);

    expect(await ownerActivity(mine)).toEqual([]);
  });
});
