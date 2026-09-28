import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeRun,
  makeWelcome,
  makeWelcomedGuest,
  FIRST_PAGE
} from '../../tests/support/seed';
import {
  DEFAULT_PER_PAGE,
  customerCsvRows,
  listCustomers,
  listOffers,
  offerCsvRows,
  offerTotals,
  parseFilter,
  parsePage
} from './admin-lists';

// The secret-leak half of this surface is covered by src/tests/meta.spec.ts.

const url = (search: string) => new URL(`https://test.local/admin/x${search}`);

describe('parsePage', () => {
  it('defaults to the first page and computes the offset', () => {
    expect(parsePage(url(''))).toEqual({ page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 });
    expect(parsePage(url('?page=3'))).toEqual({ page: 3, perPage: 25, offset: 50 });
  });

  it.each(['?page=0', '?page=-2', '?page=abc', '?page=', '?page=1.5', '?page=NaN'])(
    'clamps %s to the first page',
    (search) => {
      expect(parsePage(url(search)).page).toBe(1);
    }
  );

  it('keeps a page past the end, which renders empty with an honest total', () => {
    expect(parsePage(url('?page=999')).page).toBe(999);
  });
});

const page = (n = 1, perPage = DEFAULT_PER_PAGE) => ({
  page: n,
  perPage,
  offset: (n - 1) * perPage
});
describe('listCustomers', () => {
  beforeEach(resetDb);

  it('sums each guest’s offer history correctly', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const regular = await makeCustomer(rest.id);
    const newcomer = await makeCustomer(rest.id);
    // Two campaigns, not two welcome offers: `offer_customer_active_uq` allows
    // one offer per customer per send.
    const broadcast = await makeBroadcast(rest.id, { status: 'sent' });
    const run = await makeRun(broadcast.id, { status: 'done' });
    await makeOffer(
      { restaurantId: rest.id, customerId: regular.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({
      restaurantId: rest.id,
      customerId: regular.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    const { rows } = await listCustomers(rest.id, page());
    const byId = new Map(rows.map((r) => [r.id, r]));

    expect(byId.get(regular.id)).toMatchObject({
      offersIssued: 2,
      offersClicked: 1,
      offersRedeemed: 0
    });
    // A guest with no offers reads as zeros, not as a missing row.
    expect(byId.get(newcomer.id)).toMatchObject({
      offersIssued: 0,
      offersClicked: 0,
      offersRedeemed: 0
    });
  });

  it('pages newest signup first, with an honest total on every page', async () => {
    const rest = await makeRestaurant();
    const oldest = await makeCustomer(rest.id, { createdAt: daysFromNow(-3) });
    await makeCustomer(rest.id, { createdAt: daysFromNow(-2) });
    const newest = await makeCustomer(rest.id, { createdAt: daysFromNow(-1) });

    const first = await listCustomers(rest.id, page(1, 2));
    expect(first.total).toBe(3);
    expect(first.rows[0].id).toBe(newest.id);

    const last = await listCustomers(rest.id, page(2, 2));
    expect(last.rows).toEqual([expect.objectContaining({ id: oldest.id })]);

    // Past the end: an empty page that still knows the total, so the pager renders.
    const past = await listCustomers(rest.id, page(9, 2));
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(3);
  });

  it('finds a guest by any part of their name, email or phone, whatever the case', async () => {
    const rest = await makeRestaurant();
    const ada = await makeCustomer(rest.id, {
      name: 'Ada Lovelace',
      email: 'ada@example.test',
      phone: '+16175550101'
    });
    await makeCustomer(rest.id, {
      name: 'Grace Hopper',
      email: 'grace@example.test',
      phone: '+16175550199'
    });

    for (const query of ['lovelace', 'ADA@', '0101']) {
      const found = await listCustomers(rest.id, page(), query);
      expect(found.total).toBe(1);
      expect(found.rows.map((r) => r.id)).toEqual([ada.id]);
    }
    // Blank is no search at all, not a search for nothing.
    expect((await listCustomers(rest.id, page(), '   ')).total).toBe(2);
  });

  it('finds a guest by their phone as the console writes it', async () => {
    const rest = await makeRestaurant();
    const ada = await makeCustomer(rest.id, { phone: '+16175551933' });
    await makeCustomer(rest.id, { phone: '+16175550199' });

    // Stored as E.164, shown as "(617) 555-1933": either spelling, or part of it, finds her.
    for (const query of ['(617) 555-1933', '617-555-1933', '+1 617 555 1933', '555-1933']) {
      const found = await listCustomers(rest.id, page(), query);
      expect(found.rows.map((r) => r.id)).toEqual([ada.id]);
    }
    // Two digits is not a phone number, so no digits-only match catches everyone.
    expect((await listCustomers(rest.id, page(), '(6')).total).toBe(0);
  });

  it('treats % and _ in a search as the characters, not as a pattern', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { name: 'Plain Name' });
    // Unescaped, "%" would match every row and "_" any single character.
    expect((await listCustomers(rest.id, page(), '%')).total).toBe(0);
    expect((await listCustomers(rest.id, page(), 'Plain_Name')).total).toBe(0);
  });

  it('never finds another restaurant’s guest by searching', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id, { name: 'Only Theirs' });
    expect((await listCustomers(mine.id, page(), 'Only Theirs')).total).toBe(0);
  });

  it('keeps restaurants apart', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(mine.id);
    await makeCustomer(theirs.id);

    expect((await listCustomers(mine.id, page())).total).toBe(1);
  });
});

describe('customerCsvRows', () => {
  beforeEach(resetDb);

  it('writes one row per guest under a header, with the birthday as month-day', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { birthdayMonth: 2, birthdayDay: 29 });

    const [header, row] = await customerCsvRows(rest.id);
    expect(header[0]).toBe('Name');
    expect(row).toContain('02-29');
  });

  it('names the partner code each guest joined through, and leaves direct guests blank', async () => {
    const rest = await makeRestaurant();
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    const viaBarber = await makeCustomer(rest.id, { partnerId: barber.id });
    await makeCustomer(rest.id);

    const [header, ...rows] = await customerCsvRows(rest.id);
    const column = header.indexOf('Joined via');

    expect(column).toBe(header.indexOf('Signed up') + 1);
    expect(rows.map((r) => r[column]).sort()).toEqual(['', 'Main Street Barber']);

    const listed = await listCustomers(rest.id, page());
    expect(listed.rows.find((r) => r.id === viaBarber.id)?.partnerName).toBe('Main Street Barber');
  });
});

const scene = makeWelcomedGuest;

describe('listOffers', () => {
  beforeEach(resetDb);

  it('separates clicked, redeemed and unused', async () => {
    const { rest, welcome, cust } = await scene();
    const other = await makeCustomer(rest.id);
    const third = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: third.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    expect((await listOffers(rest.id, FIRST_PAGE, 'all')).total).toBe(3);
    expect((await listOffers(rest.id, FIRST_PAGE, 'clicked')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'redeemed')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'unused')).total).toBe(1);
    expect(parseFilter('nonsense')).toBe('all');
  });

  it('names every gift while the guest is choosing, and only the pick after', async () => {
    const { rest, welcome, cust } = await scene({}, {}, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const other = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { clickedAt: new Date(), pick: 1 }
    );

    const unused = (await listOffers(rest.id, FIRST_PAGE, 'unused')).rows;
    const clicked = (await listOffers(rest.id, FIRST_PAGE, 'clicked')).rows;
    expect(unused.map((r) => r.description)).toEqual(['A free starter · A free dessert']);
    expect(clicked.map((r) => r.description)).toEqual(['A free dessert']);

    const csv = await offerCsvRows(rest.id, 'UTC');
    const pickedRow = csv.find((row) => row.includes(other.email));
    expect(pickedRow).toContain('A free dessert');
    expect(pickedRow).not.toContain('A free starter');
  });

  it('carries the click instant, so the page can date it', async () => {
    const { rest, welcome, cust } = await scene();
    const clickedAt = new Date('2026-08-01T12:00:00Z');
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt }
    );

    const { rows } = await listOffers(rest.id, FIRST_PAGE, 'all');
    expect(rows[0].clickedAt).toEqual(clickedAt);
  });

  it('pages newest issued first, with an honest total on every page', async () => {
    const { rest, welcome, cust } = await scene();
    const oldest = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-3) }
    );
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-2) }
    );
    const third = await makeCustomer(rest.id);
    const newest = await makeOffer(
      { restaurantId: rest.id, customerId: third.id, campaignId: welcome.id },
      { issuedAt: daysFromNow(-1) }
    );

    const page = (n: number) => ({ page: n, perPage: 2, offset: (n - 1) * 2 });
    const first = await listOffers(rest.id, page(1), 'all');
    expect(first.total).toBe(3);
    expect(first.rows[0].id).toBe(newest.id);

    const last = await listOffers(rest.id, page(2), 'all');
    expect(last.rows).toEqual([expect.objectContaining({ id: oldest.id })]);
  });

  it('narrows to one guest’s offers by search, inside the chosen filter, with a matching total', async () => {
    const { rest, welcome, cust } = await scene();
    // Two matching guests: a guest holds one active offer per campaign.
    const zelda = await makeCustomer(rest.id, { name: 'Zelda Searchable' });
    const zeldaToo = await makeCustomer(rest.id, { name: 'Zelda Also' });
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: zelda.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: zeldaToo.id, campaignId: welcome.id });

    const all = await listOffers(rest.id, FIRST_PAGE, 'all', 'zelda');
    expect(all.total).toBe(2);
    expect(all.rows).toHaveLength(2);
    expect(all.rows.every((r) => r.customerId !== cust.id)).toBe(true);
    expect((await listOffers(rest.id, FIRST_PAGE, 'clicked', 'zelda')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'all', 'nobody-by-this-name')).total).toBe(0);
  });

  it('says how many gifts an unpicked offer carried and whether one was picked', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    const [row] = (await listOffers(rest.id, FIRST_PAGE, 'all')).rows;
    expect(typeof row.giftCount).toBe('number');
    expect(row.picked).toBe(false);
  });

  it('shows nothing from another restaurant', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    const other = await makeRestaurant();
    expect((await listOffers(other.id, FIRST_PAGE, 'all')).total).toBe(0);
  });
});

describe('offerCsvRows', () => {
  beforeEach(resetDb);

  it('never exports the offer token', async () => {
    // The token is the whole credential for the guest's link.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const rows = await offerCsvRows(rest.id, 'UTC');
    expect(JSON.stringify(rows)).not.toContain(off.token);
    expect(JSON.stringify(rows)).toContain(off.items[0].description);
  });

  it('prints the click as local wall-clock time in the restaurant’s zone', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      {
        issuedAt: new Date('2026-08-08T16:00:00Z'), // noon Aug 8 in New York
        clickedAt: new Date('2026-08-16T03:30:00Z') // 23:30 on the 15th in New York
      }
    );

    const [header, row] = await offerCsvRows(rest.id, 'America/New_York');
    expect(row[header.indexOf('Issued')]).toBe('2026-08-08 12:00:00');
    expect(row[header.indexOf('Clicked')]).toBe('2026-08-15 23:30:00');
  });

  it('leaves the click blank rather than inventing an instant that never happened', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const [header, row] = await offerCsvRows(rest.id, 'UTC');
    expect(row[header.indexOf('Clicked')]).toBe('');
  });
});

describe('offerTotals', () => {
  beforeEach(resetDb);

  it('counts what was issued and what was clicked', async () => {
    const { rest, welcome, cust } = await scene();
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: other.id, campaignId: welcome.id });

    expect(await offerTotals(rest.id)).toEqual({ issued: 2, clicked: 1, redeemed: 0 });
  });

  it('is all zeros for a restaurant that has issued nothing', async () => {
    const rest = await makeRestaurant();
    expect(await offerTotals(rest.id)).toEqual({ issued: 0, clicked: 0, redeemed: 0 });
  });
});
