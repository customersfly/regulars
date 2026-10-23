import { describe, expect } from 'vitest';
import { DIRECT_SOURCE } from '#lib/constants.js';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { localToday } from './dashboard';
import {
  countsFor,
  createPartner,
  findPartner,
  listPartners,
  setPartnerRetired,
  signupSources,
  sourceCounts
} from './partners';

// Which key names which partner, and how its guests are counted. Which stamps
// count as used per door is use-rule.spec's table.

describe('creating and finding partners', () => {
  test('stores the key lowercased, and refuses a second partner on it in one restaurant only', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const other = await makeRestaurant();

    const first = await createPartner(rest.id, {
      name: ' Main Street Barber ',
      key: 'Main-Street '
    });
    expect(first).toMatchObject({ name: 'Main Street Barber', key: 'main-street' });

    expect(await createPartner(rest.id, { name: 'Another', key: 'main-street' })).toBeUndefined();
    // A key is only unique per restaurant: the slug in the URL scopes it.
    expect(await createPartner(other.id, { name: 'Barber', key: 'main-street' })).toBeDefined();
  });

  test('finds a key inside its own restaurant only, however it was typed', async ({ db: _db }) => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const barber = await makePartner(theirs.id, { key: 'barber' });

    expect(await findPartner(mine.id, 'barber')).toBeUndefined();
    expect((await findPartner(theirs.id, ' BARBER '))?.id).toBe(barber.id);
    expect(await findPartner(theirs.id, '')).toBeUndefined();
  });

  test('still finds a retired partner, because its code may still be up', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    expect((await findPartner(rest.id, 'barber'))?.retiredAt).toBeInstanceOf(Date);
  });

  test('lists live partners before retired ones', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'first', name: 'First' });
    await makePartner(rest.id, { key: 'second', name: 'Second' });
    await setPartnerRetired(rest.id, 'first', true);

    expect((await listPartners(rest.id)).map((p) => p.name)).toEqual(['Second', 'First']);
  });

  test('restores a retired partner, and answers nothing for a key it does not have', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    expect((await setPartnerRetired(rest.id, 'barber', false))?.retiredAt).toBeNull();
    expect(await setPartnerRetired(rest.id, 'nobody', true)).toBeUndefined();
  });
});

describe('sourceCounts', () => {
  test('counts signups and welcome-offer use per source, with direct under null', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const barber = await makePartner(rest.id);
    const offerFor = (customerId: string, over = {}) =>
      makeOffer({ restaurantId: rest.id, customerId, campaignId: welcome.id }, over);

    const a = await makeCustomer(rest.id, { partnerId: barber.id });
    const b = await makeCustomer(rest.id, { partnerId: barber.id });
    const c = await makeCustomer(rest.id);
    await offerFor(a.id, { clickedAt: new Date() });
    await offerFor(b.id);
    await offerFor(c.id, { redeemedAt: new Date() });

    const counts = await sourceCounts(rest.id, welcome.id, 'both');

    expect(countsFor(counts, barber.id)).toEqual({ signups: 2, used: 1 });
    expect(countsFor(counts, null)).toEqual({ signups: 1, used: 1 });
  });

  test('counts use through the doors the restaurant has, in the totals and the daily table', async ({
    db: _db
  }) => {
    // The rule is use-rule.spec's; this pins that both queries pass the mode
    // they are given. An in-store restaurant's stray click is not a use.
    const rest = await makeRestaurant({ redemption: 'in-store' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const barber = await makePartner(rest.id);
    for (const stamp of [{ clickedAt: new Date() }, { redeemedAt: new Date() }]) {
      const guest = await makeCustomer(rest.id, { partnerId: barber.id });
      await makeOffer(
        { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
        stamp
      );
    }

    const counts = await sourceCounts(rest.id, welcome.id, 'in-store');
    expect(countsFor(counts, barber.id)).toEqual({ signups: 2, used: 1 });

    const sources = await signupSources({
      restaurantId: rest.id,
      timezone: rest.timezone,
      redemption: 'in-store',
      welcomeCampaignId: welcome.id
    });
    const used = sources.find((s) => s.id === barber.id)!.used;
    expect(used.reduce((sum, p) => sum + p.value, 0)).toBe(1);
  });

  test('reads a partner nobody has scanned yet as zero', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const quiet = await makePartner(rest.id);

    expect(countsFor(await sourceCounts(rest.id, welcome.id, 'both'), quiet.id)).toEqual({
      signups: 0,
      used: 0
    });
  });
});

describe('signupSources', () => {
  test('is empty for a restaurant with no partner codes', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);

    expect(
      await signupSources({ restaurantId: rest.id, timezone: rest.timezone, redemption: 'both' })
    ).toEqual([]);
  });

  test('buckets each source by the day the guest joined where the restaurant is', async ({
    db: _db
  }) => {
    // 03:30 UTC two days ago is still the evening before in New York, so a
    // UTC grouping would put this signup on the wrong day.
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    const joined = new Date();
    joined.setUTCDate(joined.getUTCDate() - 2);
    joined.setUTCHours(3, 30, 0, 0);

    const guest = await makeCustomer(rest.id, { partnerId: barber.id, createdAt: joined });
    await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeCustomer(rest.id, { createdAt: joined });

    const sources = await signupSources({
      restaurantId: rest.id,
      timezone: rest.timezone,
      redemption: 'both',
      welcomeCampaignId: welcome.id
    });
    const day = localToday(rest.timezone, joined);

    expect(sources.map((s) => s.name)).toEqual([DIRECT_SOURCE, 'Main Street Barber']);
    expect(sources[0]).toMatchObject({
      id: null,
      signups: [{ day, value: 1 }],
      used: [{ day, value: 0 }]
    });
    expect(sources[1]).toMatchObject({
      id: barber.id,
      retired: false,
      signups: [{ day, value: 1 }],
      used: [{ day, value: 1 }]
    });
  });

  test('keeps a retired partner only while it has signups in the window', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const live = await makePartner(rest.id, { name: 'Live, nobody yet' });
    const retiredBusy = await makePartner(rest.id, { name: 'Retired, still scanned', key: 'busy' });
    await makePartner(rest.id, { name: 'Retired, quiet', key: 'quiet' });
    await makeCustomer(rest.id, { partnerId: retiredBusy.id });
    await setPartnerRetired(rest.id, 'busy', true);
    await setPartnerRetired(rest.id, 'quiet', true);

    const sources = await signupSources({
      restaurantId: rest.id,
      timezone: rest.timezone,
      redemption: 'both'
    });

    expect(sources.map((s) => [s.name, s.retired])).toEqual([
      [DIRECT_SOURCE, false],
      [live.name, false],
      ['Retired, still scanned', true]
    ]);
  });
});
