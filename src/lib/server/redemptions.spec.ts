import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeWelcomedGuest,
  FIRST_PAGE
} from '../../tests/support/seed';
import { offer } from './db/schema';
import { offerExpiresAt } from './time';

import {
  extendableOffer,
  extendExpiry,
  listOffers,
  offerCsvRows,
  offerTotals,
  overrideCheckAmount,
  undoRedemption
} from './redemptions';

const scene = makeWelcomedGuest;

async function offerById(id: string) {
  const db = await testDb();
  const [row] = await db.select().from(offer).where(eq(offer.id, id));
  return row;
}

describe('listOffers', () => {
  beforeEach(resetDb);

  it('separates live, expired and redeemed', async () => {
    const { rest, welcome, cust } = await scene();
    const other = await makeCustomer(rest.id);
    const third = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    await makeOffer(
      { restaurantId: rest.id, customerId: other.id, campaignId: welcome.id },
      { expiresAt: daysFromNow(-1) }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: third.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    expect((await listOffers(rest.id, FIRST_PAGE, 'all')).total).toBe(3);
    expect((await listOffers(rest.id, FIRST_PAGE, 'unredeemed')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'expired')).total).toBe(1);
    expect((await listOffers(rest.id, FIRST_PAGE, 'redeemed')).total).toBe(1);
  });

  it('counts a redeemed offer past its date as redeemed, not expired', async () => {
    // It was used. Expiry is about what the guest can still do, and they
    // already did it.
    const { rest, welcome, cust } = await scene();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { expiresAt: daysFromNow(-5), redeemedAt: daysFromNow(-6) }
    );

    expect((await listOffers(rest.id, FIRST_PAGE, 'expired')).total).toBe(0);
    expect((await listOffers(rest.id, FIRST_PAGE, 'redeemed')).total).toBe(1);
  });

  it('shows nothing from another restaurant', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    const other = await makeRestaurant();
    expect((await listOffers(other.id, FIRST_PAGE, 'all')).total).toBe(0);
  });
});

describe('undoRedemption', () => {
  beforeEach(resetDb);

  it('clears the redemption and the check amount together', async () => {
    // Both, not just the timestamp: the owner dashboards sum check amounts
    // with no redeemed filter, so leaving one behind keeps counting revenue
    // for an offer nobody redeemed. Clearing it also re-opens the staff
    // recording path, which is guarded on the column being null.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 4200 }
    );

    expect(await undoRedemption(rest.id, off.id)).toEqual({ ok: true });

    const after = await offerById(off.id);
    expect(after.redeemedAt).toBeNull();
    expect(after.checkAmountCents).toBeNull();
  });

  it('refuses an offer that was never redeemed', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    expect(await undoRedemption(rest.id, off.id)).toEqual({ ok: false, reason: 'not-redeemed' });
  });

  it('reports the collision rather than throwing when the slot is taken', async () => {
    // Clearing redeemedAt moves the row back into offer_customer_active_uq. If
    // the guest has since been issued another offer in the same bucket, the
    // undo cannot land — and the admin needs to be told why, not shown a 500.
    const { rest, welcome, cust } = await scene();
    const used = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    expect(await undoRedemption(rest.id, used.id)).toEqual({ ok: false, reason: 'slot-taken' });
    // ...and the offer is untouched.
    expect((await offerById(used.id)).redeemedAt).not.toBeNull();
  });

  it('succeeds when the other offer is in a different bucket', async () => {
    // A broadcast offer keys on its run, so it does not occupy the welcome
    // campaign's slot.
    const { rest, welcome, cust } = await scene();
    const broadcast = await makeBroadcast(rest.id, { status: 'sent' });
    const run = await makeRun(broadcast.id, { status: 'done' });
    const used = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    expect(await undoRedemption(rest.id, used.id)).toEqual({ ok: true });
  });

  it('refuses another restaurant’s offer', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    const other = await makeRestaurant();

    expect(await undoRedemption(other.id, off.id)).toEqual({ ok: false, reason: 'not-redeemed' });
    expect((await offerById(off.id)).redeemedAt).not.toBeNull();
  });
});

describe('overrideCheckAmount', () => {
  beforeEach(resetDb);

  it('overwrites what staff recorded, unlike the redeem page', async () => {
    // The redeem page is first-write-wins so repeat submissions cannot clobber
    // a figure; correcting one is deliberately an admin action instead.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 1000 }
    );

    expect(await overrideCheckAmount(rest.id, off.id, 8850)).toEqual({ ok: true });
    expect((await offerById(off.id)).checkAmountCents).toBe(8850);
  });

  it('clears the amount when given null', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 1000 }
    );

    expect(await overrideCheckAmount(rest.id, off.id, null)).toEqual({ ok: true });
    expect((await offerById(off.id)).checkAmountCents).toBeNull();
  });

  it('refuses to put an amount on an offer nobody redeemed', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    expect(await overrideCheckAmount(rest.id, off.id, 5000)).toEqual({
      ok: false,
      reason: 'not-redeemed'
    });
  });
});

describe('extendExpiry', () => {
  beforeEach(resetDb);

  it('moves the expiry to the end of that day in the restaurant’s zone', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { expiresAt: daysFromNow(1) }
    );

    const result = await extendExpiry(rest.id, off.id, 30, rest.timezone);
    expect(result.ok).toBe(true);

    const after = await offerById(off.id);
    const local = new Intl.DateTimeFormat('en-CA', {
      timeZone: rest.timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    }).format(after.expiresAt);
    expect(local).toBe('23:59:59');
  });

  it('refuses to shorten an offer', async () => {
    // A guest was promised a date; an admin picking the default must not
    // quietly take three weeks off it.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { expiresAt: daysFromNow(60) }
    );

    expect(await extendExpiry(rest.id, off.id, 7, rest.timezone)).toEqual({
      ok: false,
      reason: 'not-later'
    });
  });

  it('refuses a redeemed offer, which has nothing left to extend', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    expect(await extendExpiry(rest.id, off.id, 30, rest.timezone)).toEqual({
      ok: false,
      reason: 'redeemed'
    });
  });

  it('refuses an offer that does not exist, or belongs elsewhere', async () => {
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const other = await makeRestaurant();

    expect(await extendExpiry(other.id, off.id, 30, other.timezone)).toEqual({
      ok: false,
      reason: 'not-found'
    });
    expect(
      await extendExpiry(rest.id, '00000000-0000-4000-8000-000000000000', 30, rest.timezone)
    ).toEqual({ ok: false, reason: 'not-found' });
  });

  it('guards its write, so a redemption landing mid-call cannot be missed', async () => {
    // `extendExpiry` reads, decides, then writes — two round trips, with staff
    // at the counter in between. The write carries `redeemed_at is null` and
    // the function checks what it matched, so a redemption in that gap yields
    // a refusal rather than a success message for an expiry never written.
    //
    // Producing that interleaving needs two connections and PGlite has one, so
    // what is asserted is the guard that makes the branch fire. It runs the
    // predicate `extendExpiry` itself uses — imported, not copied, so this
    // cannot keep passing against a shape the real UPDATE has moved on from.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    const db = await testDb();

    const matched = await db
      .update(offer)
      .set({ expiresAt: daysFromNow(90) })
      .where(extendableOffer(rest.id, off.id))
      .returning({ id: offer.id });

    expect(matched).toHaveLength(0);
    expect((await offerById(off.id)).expiresAt).not.toEqual(daysFromNow(90));
  });
});

describe('offerCsvRows', () => {
  beforeEach(resetDb);

  it('never exports the offer token', async () => {
    // The token is the whole authentication for the guest's own offer page. A
    // spreadsheet of working offer links is exactly what this must not be.
    const { rest, welcome, cust } = await scene();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const rows = await offerCsvRows(rest.id, 'UTC');
    expect(JSON.stringify(rows)).not.toContain(off.token);
    // The code, by contrast, is meant to be shared — staff type it in.
    expect(JSON.stringify(rows)).toContain(off.code);
  });

  it('writes the check amount in dollars so a spreadsheet can sum it', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 1234 }
    );

    const [, row] = await offerCsvRows(rest.id, 'UTC');
    expect(row.at(-1)).toBe('12.34');
  });

  it('leaves the amount blank rather than writing a zero that was never recorded', async () => {
    const { rest, welcome, cust } = await scene();
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const [, row] = await offerCsvRows(rest.id, 'UTC');
    expect(row.at(-1)).toBe('');
  });

  it('prints the expiry as the local date the owner picked, not the UTC day after', async () => {
    // An expiry is stored as 23:59:59.999 in the restaurant's zone, so for any
    // zone behind UTC the stored instant falls on the next calendar day.
    // Rendered raw, an offer used on its last evening looks honored after
    // expiry; rendered locally, the whole row tells one coherent story.
    const { rest, welcome, cust } = await scene();
    const issued = new Date('2026-08-08T16:00:00Z'); // noon Aug 8 in New York
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      {
        issuedAt: issued,
        expiresAt: offerExpiresAt(issued, 7, 'America/New_York'), // 2026-08-16T03:59:59.999Z
        redeemedAt: new Date('2026-08-16T03:30:00Z') // 23:30 on the 15th in New York
      }
    );

    const [header, row] = await offerCsvRows(rest.id, 'America/New_York');
    expect(row[header.indexOf('Expires')]).toBe('2026-08-15');
    expect(row[header.indexOf('Issued')]).toBe('2026-08-08 12:00:00');
    expect(row[header.indexOf('Redeemed')]).toBe('2026-08-15 23:30:00');
  });

  it('prints the moment a retired offer actually died, not a full last day', async () => {
    // Every issuer writes end-of-local-day expiries, but the cancel sweep
    // retires a stopped broadcast's undelivered offers at the sweep instant
    // (decisions.md §20). A bare date would assert the offer was good all
    // day — the exact question an export gets pulled up to settle.
    const { rest, welcome, cust } = await scene();
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { expiresAt: new Date('2026-08-15T18:07:00Z') } // 14:07 in New York
    );

    const [header, row] = await offerCsvRows(rest.id, 'America/New_York');
    expect(row[header.indexOf('Expires')]).toBe('2026-08-15 14:07:00');
  });
});

describe('offerTotals', () => {
  beforeEach(resetDb);

  it('counts what was issued, what was used, and what it was worth', async () => {
    const { rest, welcome, cust } = await scene();
    const other = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date(), checkAmountCents: 4200 }
    );
    await makeOffer({ restaurantId: rest.id, customerId: other.id, campaignId: welcome.id });

    expect(await offerTotals(rest.id)).toEqual({ issued: 2, redeemed: 1, recordedCents: 4200 });
  });

  it('is all zeros for a restaurant that has issued nothing', async () => {
    const rest = await makeRestaurant();
    expect(await offerTotals(rest.id)).toEqual({ issued: 0, redeemed: 0, recordedCents: 0 });
  });
});
