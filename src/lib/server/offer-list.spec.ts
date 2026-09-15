import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcomedGuest,
  FIRST_PAGE
} from '../../tests/support/seed';

import { listOffers, offerCsvRows, offerTotals, parseFilter } from './offer-list';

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
    // The old bookmark still means what it meant.
    expect(parseFilter('unclicked')).toBe('unused');
    expect(parseFilter('nonsense')).toBe('all');
  });

  it('names every gift while the guest is choosing, and only the pick after', async () => {
    // A list of three gifts under a "clicked" badge would read as a guest who
    // took all three (decisions.md §52).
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
    expect(first.pageCount).toBe(2);
    expect(first.rows[0].id).toBe(newest.id);

    const last = await listOffers(rest.id, page(2), 'all');
    expect(last.rows).toEqual([expect.objectContaining({ id: oldest.id })]);
  });

  it('narrows to one guest’s offers by search, inside the chosen filter, with a matching total', async () => {
    const { rest, welcome, cust } = await scene();
    // Two matching guests rather than two offers to one: a guest holds one
    // active offer per campaign (`offer_customer_active_uq`).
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
    // The filter and the search both hold: the counter must not count the
    // other guest's rows the page cannot show.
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
    // The token is the whole authentication for the guest's own tracked link,
    // and opening one records a click the guest never made. A spreadsheet of
    // working links is exactly what this must not be.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const rows = await offerCsvRows(rest.id, 'UTC');
    expect(JSON.stringify(rows)).not.toContain(off.token);
    // The description, by contrast, is meant to be there.
    expect(JSON.stringify(rows)).toContain(off.items[0].description);
  });

  it('prints the click as local wall-clock time in the restaurant’s zone', async () => {
    // A late-evening click is stored past midnight UTC; rendered raw it lands
    // on the day after the one the restaurant lived it.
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
