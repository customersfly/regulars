import { beforeEach, describe, expect, it } from 'vitest';
import { DIRECT_SOURCE } from '$lib/constants';
import { resetDb } from '../../tests/support/db';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../tests/support/seed';
import { localToday } from './dashboard-history';
import {
  countsFor,
  createPartner,
  findPartner,
  listPartners,
  partnerSignupUrl,
  setPartnerRetired,
  signupSources,
  sourceCounts
} from './partners';

// Pins the URL a code encodes, which key names which partner, and how guests are counted.

describe('partnerSignupUrl', () => {
  it('puts the key on the restaurant’s one signup page', () => {
    expect(partnerSignupUrl('https://app.test', 'bella-vista', 'main-street-barber')).toBe(
      'https://app.test/bella-vista/vip?via=main-street-barber'
    );
  });
});

describe('creating and finding partners', () => {
  beforeEach(resetDb);

  it('stores the key lowercased and refuses a second partner on it', async () => {
    const rest = await makeRestaurant();

    const first = await createPartner(rest.id, {
      name: ' Main Street Barber ',
      key: 'Main-Street '
    });
    expect(first).toMatchObject({
      ok: true,
      partner: { name: 'Main Street Barber', key: 'main-street' }
    });

    expect(await createPartner(rest.id, { name: 'Another', key: 'main-street' })).toEqual({
      ok: false,
      reason: 'key-taken'
    });
  });

  it('lets two restaurants use the same key', async () => {
    // A key is only unique per restaurant — the slug in the URL scopes it.
    const a = await makeRestaurant();
    const b = await makeRestaurant();
    await createPartner(a.id, { name: 'Gym', key: 'gym' });

    expect((await createPartner(b.id, { name: 'Gym', key: 'gym' })).ok).toBe(true);
  });

  it('finds a key inside its own restaurant only, however it was typed', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const barber = await makePartner(theirs.id, { key: 'barber' });

    expect(await findPartner(mine.id, 'barber')).toBeUndefined();
    expect((await findPartner(theirs.id, ' BARBER '))?.id).toBe(barber.id);
    expect(await findPartner(theirs.id, '')).toBeUndefined();
  });

  it('still finds a retired partner, because its code may still be up', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    expect((await findPartner(rest.id, 'barber'))?.retiredAt).toBeInstanceOf(Date);
  });

  it('lists live partners before retired ones', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'first', name: 'First' });
    await makePartner(rest.id, { key: 'second', name: 'Second' });
    await setPartnerRetired(rest.id, 'first', true);

    expect((await listPartners(rest.id)).map((p) => p.name)).toEqual(['Second', 'First']);
  });

  it('restores a retired partner, and answers nothing for a key it does not have', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    expect((await setPartnerRetired(rest.id, 'barber', false))?.retiredAt).toBeNull();
    expect(await setPartnerRetired(rest.id, 'nobody', true)).toBeUndefined();
  });
});

describe('sourceCounts', () => {
  beforeEach(resetDb);

  it('counts signups and welcome-offer use per source, with direct under null', async () => {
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

  it('counts use through the doors the restaurant has, as the tiles do', async () => {
    // The sources table and the rate tile read one rule: an online-only
    // restaurant's stray redemption is not a use, nor an in-store one's click.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const clicked = await makeCustomer(rest.id);
    const redeemed = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: clicked.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: redeemed.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    expect(countsFor(await sourceCounts(rest.id, welcome.id, 'online'), null).used).toBe(1);
    expect(countsFor(await sourceCounts(rest.id, welcome.id, 'in-store'), null).used).toBe(1);
    expect(countsFor(await sourceCounts(rest.id, welcome.id, 'both'), null).used).toBe(2);
  });

  it('reads a partner nobody has scanned yet as zero', async () => {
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
  beforeEach(resetDb);

  it('is empty for a restaurant with no partner codes', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);

    expect(
      await signupSources({ restaurantId: rest.id, timezone: rest.timezone, redemption: 'both' })
    ).toEqual([]);
  });

  it('buckets each source by the day the guest joined where the restaurant is', async () => {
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

  it('keeps a retired partner only while it has signups in the window', async () => {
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
