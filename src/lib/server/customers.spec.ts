import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makePartner,
  makeRun,
  makeWelcome
} from '../../tests/support/seed';
import { customerCsvRows, listCustomers } from './customers';
import { DEFAULT_PER_PAGE } from './paging';

/**
 * The admin guest list. The secret-leak half of this surface is covered by
 * src/tests/meta.spec.ts; these are the numbers an admin reads.
 */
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
    // The regular used their welcome offer's ordering link and holds an
    // untouched broadcast offer. Two campaigns, not two welcome offers:
    // `offer_customer_active_uq` allows one live offer per customer per send,
    // and a click no longer frees the slot the way a redemption once did.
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
    expect(first.pageCount).toBe(2);
    expect(first.rows[0].id).toBe(newest.id);

    const last = await listCustomers(rest.id, page(2, 2));
    expect(last.rows).toEqual([expect.objectContaining({ id: oldest.id })]);

    // Past the end: an empty page that still knows the total, so the pager
    // renders rather than teleporting the admin back to page one.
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
