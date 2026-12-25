import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { customerCsv, listCustomers, listOffers, offerCsv, PER_PAGE } from './admin-lists.ts';

describe('guest search', () => {
  test('finds a phone by its digits however it is typed, and nobody else’s guests', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    await makeCustomer(r, { name: 'Ann', phone: '+16175551933' });
    await makeCustomer(r, { name: 'Bob', phone: '+16175550000' });
    await makeCustomer(await makeRestaurant(), { name: 'Elsewhere', phone: '+16175551933' });

    for (const typed of ['(617) 555-1933', '617.555.1933', '5551933']) {
      const { rows, total } = await listCustomers(r.id, typed);
      expect({ typed, names: rows.map((g) => g.name), total }).toEqual({
        typed,
        names: ['Ann'],
        total: 1,
      });
    }
    expect((await listCustomers(r.id, 'nobody')).total).toBe(0);
  });

  test('pages 25 at a time, newest first, with the total over every page', async ({ db: _db }) => {
    const r = await makeRestaurant();
    const start = Date.UTC(2026, 0, 1);
    for (let i = 0; i < PER_PAGE + 2; i++) {
      await makeCustomer(r, { name: `Guest ${i}`, createdAt: new Date(start + i * 60_000) });
    }
    const first = await listCustomers(r.id, '', 1);
    const second = await listCustomers(r.id, '', 2);
    expect(first).toMatchObject({ total: PER_PAGE + 2, perPage: PER_PAGE });
    expect(first.rows).toHaveLength(PER_PAGE);
    expect(first.rows[0].name).toBe(`Guest ${PER_PAGE + 1}`);
    expect(second.rows.map((g) => g.name)).toEqual(['Guest 1', 'Guest 0']);
  });

  test('an offer search reads the guest it went to', async ({ db: _db }) => {
    const r = await makeRestaurant();
    const welcome = await makeCampaign(r);
    await makeOffer(await makeCustomer(r, { name: 'Ann' }), welcome);
    await makeOffer(await makeCustomer(r, { name: 'Bob' }), welcome);
    const { rows } = await listOffers(r.id, { query: 'ann' });
    expect(rows.map((o) => o.name)).toEqual(['Ann']);
  });
});

describe('CSV exports', () => {
  test('carry no tokens, guests in UTC and offers in the restaurant’s zone', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant({ timezone: 'America/Los_Angeles' });
    const at = new Date('2026-07-04T18:30:00Z');
    const guest = await makeCustomer(r, { name: 'Ann', createdAt: at });
    const offer = await makeOffer(guest, await makeCampaign(r, { name: 'Welcome' }), {
      issuedAt: at,
      clickedAt: at,
    });
    await makeOfferItems(offer, [{ description: 'A free tiramisù' }]);

    const guests = await customerCsv(r.id);
    const offers = await offerCsv(r);
    const all = JSON.stringify([guests, offers]);
    expect(all).not.toContain(guest.unsubscribeToken);
    expect(all).not.toContain(offer.token);

    expect(guests[1][guests[0].indexOf('Signed up')]).toBe('2026-07-04T18:30:00.000Z');
    const row = offers[1];
    expect(row[offers[0].indexOf('Offer')]).toBe('A free tiramisù');
    expect(row[offers[0].indexOf('Issued')]).toBe('2026-07-04 11:30:00');
    expect(row[offers[0].indexOf('Clicked')]).toBe('2026-07-04 11:30:00');
  });
});
