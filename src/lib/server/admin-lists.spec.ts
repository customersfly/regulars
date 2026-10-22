import { describe, expect, it } from 'vitest';
import { ago, DAY } from '../../tests/support/clock';
import {
  FIRST_PAGE,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeRun,
  makeWelcome,
  makeWelcomedGuest,
  makeWelcomedOffer
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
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

const url = (search: string) => new URL(`https://test.local/admin/x${search}`);

const page = (n = 1, perPage = DEFAULT_PER_PAGE) => ({
  page: n,
  perPage,
  offset: (n - 1) * perPage
});

describe('parsePage', () => {
  it('defaults to the first page and computes the offset', () => {
    expect(parsePage(url(''))).toEqual({ page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 });
    expect(parsePage(url('?page=3'))).toEqual({ page: 3, perPage: 25, offset: 50 });
  });

  it.each(['?page=0', '?page=abc', '?page=1.5'])('clamps %s to the first page', (search) => {
    expect(parsePage(url(search)).page).toBe(1);
  });

  it('keeps a page past the end, which renders empty with an honest total', () => {
    expect(parsePage(url('?page=999')).page).toBe(999);
  });
});

describe('the admin lists and exports', () => {
  test('never show another restaurant’s guests or offers, searching included', async ({
    db: _db
  }) => {
    const { rest: theirs, welcome, cust } = await makeWelcomedGuest({}, { name: 'Only Theirs' });
    await makeOffer({ restaurantId: theirs.id, customerId: cust.id, campaignId: welcome.id });
    const mine = await makeRestaurant();
    await makeCustomer(mine.id);

    expect((await listCustomers(mine.id, page())).total).toBe(1);
    expect((await listCustomers(mine.id, page(), 'Only Theirs')).total).toBe(0);
    expect((await listOffers(mine.id, FIRST_PAGE, 'all')).total).toBe(0);
    expect(await customerCsvRows(mine.id)).toHaveLength(2);
    expect(await offerCsvRows(mine.id, 'UTC')).toHaveLength(1);
  });

  // Both tokens are live credentials: the unsubscribe token ends a guest's
  // mail, the offer token is the whole credential for their link. Asserted on
  // the real payloads, so a change to a column list cannot quietly let one out.
  test.for([
    { payload: 'the guest list', read: (id: string) => listCustomers(id, FIRST_PAGE) },
    { payload: 'the guest export', read: (id: string) => customerCsvRows(id) },
    { payload: 'the offer list', read: (id: string) => listOffers(id, FIRST_PAGE, 'all') },
    { payload: 'the offer export', read: (id: string) => offerCsvRows(id, 'UTC') }
  ])('keep both tokens out of $payload', async ({ read }, { db: _db }) => {
    const { rest, cust, off } = await makeWelcomedOffer();

    const payload = JSON.stringify(await read(rest.id));

    expect(cust.unsubscribeToken).toBeTruthy();
    expect(off.token).toBeTruthy();
    expect(payload).not.toContain(cust.unsubscribeToken);
    expect(payload).not.toContain(off.token);
    // Otherwise this would pass just as well against empty output.
    expect(payload).toContain(cust.email);
  });
});

describe('listCustomers', () => {
  test('sums each guest’s offer history correctly', async ({ db: _db }) => {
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

  test('pages newest signup first, with an honest total on every page', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const oldest = await makeCustomer(rest.id, { createdAt: ago(3 * DAY) });
    await makeCustomer(rest.id, { createdAt: ago(2 * DAY) });
    const newest = await makeCustomer(rest.id, { createdAt: ago(DAY) });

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

  test('finds a guest by any part of their name, email or phone, whatever the case', async ({
    db: _db
  }) => {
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

  test('finds a guest by their phone as the console writes it', async ({ db: _db }) => {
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

  test('treats % and _ in a search as the characters, not as a pattern', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { name: 'Plain Name' });
    // Unescaped, "%" would match every row and "_" any single character.
    expect((await listCustomers(rest.id, page(), '%')).total).toBe(0);
    expect((await listCustomers(rest.id, page(), 'Plain_Name')).total).toBe(0);
  });
});

describe('customerCsvRows', () => {
  test('writes one row per guest under a header, with the birthday and the partner code', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const barber = await makePartner(rest.id, { name: 'Main Street Barber' });
    const viaBarber = await makeCustomer(rest.id, {
      partnerId: barber.id,
      birthdayMonth: 2,
      birthdayDay: 29
    });
    await makeCustomer(rest.id);

    const [header, ...rows] = await customerCsvRows(rest.id);
    const joinedVia = header.indexOf('Joined via');

    expect(header[0]).toBe('Name');
    expect(rows).toHaveLength(2);
    // Month and day: the column stores no year.
    expect(rows.find((r) => r.includes(viaBarber.email))).toContain('02-29');
    // Direct guests are blank, not "direct".
    expect(joinedVia).toBe(header.indexOf('Signed up') + 1);
    expect(rows.map((r) => r[joinedVia]).sort()).toEqual(['', 'Main Street Barber']);

    const listed = await listCustomers(rest.id, page());
    expect(listed.rows.find((r) => r.id === viaBarber.id)?.partnerName).toBe('Main Street Barber');
  });
});

describe('listOffers', () => {
  test('separates clicked, redeemed and unused, carrying the click instant', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const other = await makeCustomer(rest.id);
    const third = await makeCustomer(rest.id);
    const clickedAt = new Date('2026-08-01T12:00:00Z');
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { clickedAt }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: third.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    expect((await listOffers(rest.id, FIRST_PAGE, 'all')).total).toBe(3);
    expect((await listOffers(rest.id, FIRST_PAGE, 'redeemed')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'unused')).total).toBe(1);
    const clicked = await listOffers(rest.id, FIRST_PAGE, 'clicked');
    expect(clicked.total).toBe(1);
    // The instant, so the page can date it in the viewer's words.
    expect(clicked.rows[0].clickedAt).toEqual(clickedAt);
    expect(parseFilter('nonsense')).toBe('all');
  });

  test('names every gift while the guest is choosing, and only the pick after', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest({}, {}, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const other = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { clickedAt: new Date(), pick: 1 }
    );

    const [unused] = (await listOffers(rest.id, FIRST_PAGE, 'unused')).rows;
    const [picked] = (await listOffers(rest.id, FIRST_PAGE, 'clicked')).rows;
    expect(unused).toMatchObject({
      description: 'A free starter · A free dessert',
      giftCount: 2,
      picked: false
    });
    expect(picked).toMatchObject({ description: 'A free dessert', picked: true });

    const csv = await offerCsvRows(rest.id, 'UTC');
    const pickedRow = csv.find((row) => row.includes(other.email));
    expect(pickedRow).toContain('A free dessert');
    expect(pickedRow).not.toContain('A free starter');
  });

  test('pages newest issued first, with an honest total on every page', async ({ db: _db }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const oldest = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { issuedAt: ago(3 * DAY) }
    );
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { issuedAt: ago(2 * DAY) }
    );
    const third = await makeCustomer(rest.id);
    const newest = await makeOffer(
      { restaurantId: rest.id, customerId: third.id, campaignId: welcome.id },
      { issuedAt: ago(DAY) }
    );

    const first = await listOffers(rest.id, page(1, 2), 'all');
    expect(first.total).toBe(3);
    expect(first.rows[0].id).toBe(newest.id);

    const last = await listOffers(rest.id, page(2, 2), 'all');
    expect(last.rows).toEqual([expect.objectContaining({ id: oldest.id })]);
  });

  test('narrows to one guest’s offers by search, inside the chosen filter, with a matching total', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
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
});

describe('offerCsvRows', () => {
  test('prints the click as local wall-clock time, and leaves it blank when there was none', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const unopened = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      {
        issuedAt: new Date('2026-08-08T16:00:00Z'), // noon Aug 8 in New York
        clickedAt: new Date('2026-08-16T03:30:00Z') // 23:30 on the 15th in New York
      }
    );
    await makeOffer({ restaurantId: rest.id, customerId: unopened.id, campaignId: welcome.id });

    const [header, ...rows] = await offerCsvRows(rest.id, 'America/New_York');
    const clicked = rows.find((r) => r.includes(cust.email))!;
    expect(clicked[header.indexOf('Issued')]).toBe('2026-08-08 12:00:00');
    expect(clicked[header.indexOf('Clicked')]).toBe('2026-08-15 23:30:00');
    // Blank, rather than an instant that never happened.
    expect(rows.find((r) => r.includes(unopened.email))![header.indexOf('Clicked')]).toBe('');
  });
});

describe('a call in the offer list', () => {
  test('is carried on the row, says when it was the first click, and is printed beside it', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const later = await makeCustomer(rest.id);
    const at = new Date('2026-08-16T03:30:00Z');
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: at, calledAt: at }
    );
    // An online tap first, the call a day on: two stamps, two rows on the page.
    await makeOffer(
      { restaurantId: rest.id, customerId: later.id, campaignId: welcome.id },
      { clickedAt: at, calledAt: new Date('2026-08-17T03:30:00Z') }
    );

    const { rows } = await listOffers(rest.id, FIRST_PAGE, 'clicked');
    expect(rows.find((r) => r.email === cust.email)).toMatchObject({
      calledAt: at,
      calledFirst: true
    });
    expect(rows.find((r) => r.email === later.email)).toMatchObject({ calledFirst: false });

    const [header, ...csv] = await offerCsvRows(rest.id, 'UTC');
    const row = csv.find((r) => r.includes(cust.email))!;
    expect(row[header.indexOf('Clicked')]).toBe('2026-08-16 03:30:00');
    expect(row[header.indexOf('Called')]).toBe('2026-08-16 03:30:00');
  });
});

describe('offerTotals', () => {
  test('counts what was issued and what was clicked, and is all zeros before anything', async ({
    db: _db
  }) => {
    const { rest, welcome, cust } = await makeWelcomedGuest();
    expect(await offerTotals(rest.id)).toEqual({ issued: 0, clicked: 0, redeemed: 0 });

    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: other.id, campaignId: welcome.id });

    expect(await offerTotals(rest.id)).toEqual({ issued: 2, clicked: 1, redeemed: 0 });
  });
});
