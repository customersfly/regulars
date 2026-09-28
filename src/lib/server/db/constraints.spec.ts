import { eq } from 'drizzle-orm';
import { describe, expect, vi } from 'vitest';
import type { TestDb } from '../../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeWelcomedOffer
} from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { dueFor } from '../stages';
import { customer, offer, offerItem } from './schema';

/**
 * The constraints the code leans on, by name or by behaviour. Everything else
 * the schema declares is the schema's business; these are the ones whose loss
 * would let a flow do something it relies on the database to refuse.
 */

/** The constraint a write broke, as Postgres names it, or throws if it succeeded. */
async function brokenBy(write: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await write();
  } catch (e) {
    // Drizzle wraps the driver's error; PGlite puts the constraint name on it.
    const cause = (e as { cause?: { code?: string; constraint?: string } }).cause;
    // Unique, foreign key and check violations; anything else is a real failure.
    if (cause?.code && ['23505', '23503', '23514'].includes(cause.code)) return cause.constraint;
    throw e;
  }
  throw new Error('expected a constraint violation, but the write succeeded');
}

/** Two broadcasts of one restaurant, a guest, and a live run of the second. */
async function twoBroadcasts() {
  const rest = await makeRestaurant();
  const a = await makeBroadcast(rest.id, { status: 'sending' });
  const b = await makeBroadcast(rest.id, { status: 'sending' });
  const cust = await makeCustomer(rest.id);
  const runOfB = await makeRun(b.id);
  return { rest, a, b, cust, runOfB };
}

interface Violation {
  constraint: string;
  refuses: string;
  /** Builds the scene and hands back the write the constraint must refuse. */
  arrange: (db: TestDb) => Promise<() => Promise<unknown>>;
}

const VIOLATIONS: Violation[] = [
  {
    // A double signup: enrollment inserts the guest `on conflict do nothing`
    // and treats any unique violation on the table as the same guest again.
    constraint: 'customer_restaurant_email_uq',
    refuses: 'a second guest with one email at one restaurant',
    arrange: async () => {
      const rest = await makeRestaurant();
      await makeCustomer(rest.id, { email: 'guest@example.test' });
      return () => makeCustomer(rest.id, { email: 'guest@example.test' });
    }
  },
  {
    constraint: 'customer_restaurant_phone_uq',
    refuses: 'a second guest with one phone at one restaurant',
    arrange: async () => {
      const rest = await makeRestaurant();
      await makeCustomer(rest.id, { phone: '+12125550123' });
      return () =>
        makeCustomer(rest.id, { phone: '+12125550123', email: 'someone-else@example.test' });
    }
  },
  {
    // One offer per guest per send, forever: `issueOrAdopt` inserts `on conflict
    // do nothing` against it, so two signups at once issue one welcome offer.
    constraint: 'offer_customer_active_uq',
    refuses: 'a second welcome offer, even once the first is used',
    arrange: async () => {
      // A used gift is spent, not vacated: nothing ever frees the slot.
      const { rest, cust, welcome } = await makeWelcomedOffer({
        clickedAt: new Date(),
        redeemedAt: new Date()
      });
      return () =>
        makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    }
  },
  {
    constraint: 'offer_customer_active_uq',
    refuses: 'a second offer to one guest within one run',
    arrange: async () => {
      const { rest, b, cust, runOfB } = await twoBroadcasts();
      const where = { restaurantId: rest.id, customerId: cust.id, campaignId: b.id };
      await makeOffer({ ...where, runId: runOfB.id });
      return () => makeOffer({ ...where, runId: runOfB.id });
    }
  },
  {
    // The CHECK leads with `(month is null) = (day is null)`: the obvious
    // `(both null) or (both in range)` is NULL for a half pair, and a CHECK
    // refuses only an explicit FALSE.
    constraint: 'customer_birthday_valid',
    refuses: 'a birthday month without a day',
    arrange: async () => {
      const rest = await makeRestaurant();
      return () => makeCustomer(rest.id, { birthdayMonth: 6, birthdayDay: null });
    }
  },
  {
    constraint: 'customer_birthday_valid',
    refuses: 'a birthday day without a month',
    arrange: async () => {
      const rest = await makeRestaurant();
      return () => makeCustomer(rest.id, { birthdayMonth: null, birthdayDay: 12 });
    }
  },
  {
    constraint: 'customer_birthday_valid',
    refuses: 'a date no calendar has',
    arrange: async () => {
      const rest = await makeRestaurant();
      return () => makeCustomer(rest.id, { birthdayMonth: 4, birthdayDay: 31 });
    }
  },
  {
    // Without it the active-offer index would file the row under the wrong send.
    constraint: 'offer_run_campaign_fk',
    refuses: 'an offer citing a run of another campaign',
    arrange: async () => {
      const { rest, a, cust, runOfB } = await twoBroadcasts();
      return () =>
        makeOffer({
          restaurantId: rest.id,
          customerId: cust.id,
          campaignId: a.id,
          runId: runOfB.id
        });
    }
  },
  {
    constraint: 'message_run_campaign_fk',
    refuses: 'a message citing a run of another campaign',
    arrange: async () => {
      const { rest, a, cust, runOfB } = await twoBroadcasts();
      return () =>
        makeMessage({
          restaurantId: rest.id,
          customerId: cust.id,
          campaignId: a.id,
          runId: runOfB.id
        });
    }
  },
  {
    constraint: 'offer_chosen_item_id_offer_item_id_fk',
    refuses: 'deleting a picked gift out from under its offer',
    arrange: async (db) => {
      const { off } = await makeWelcomedOffer({ pick: 0 });
      return () => db.delete(offerItem).where(eq(offerItem.id, off.items[0].id));
    }
  }
];

describe('the constraints the code relies on', () => {
  test.for(VIOLATIONS)('$constraint refuses $refuses', async ({ constraint, arrange }, { db }) => {
    const write = await arrange(db);
    expect(await brokenBy(write)).toBe(constraint);
  });

  test('offer_customer_active_uq keys on the send, so a new run and another campaign both issue', async ({
    db
  }) => {
    // A yearly automation's second year is a new run and must not collide with
    // its first; the welcome, with no run, is keyed on its campaign.
    const { rest, cust } = await makeWelcomedOffer();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const where = { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id };
    const lastYear = await makeRun(broadcast.id, { status: 'done' });
    const thisYear = await makeRun(broadcast.id);

    await makeOffer({ ...where, runId: lastYear.id });
    await makeOffer({ ...where, runId: thisYear.id });

    expect(await db.select().from(offer).where(eq(offer.customerId, cust.id))).toHaveLength(3);
  });

  test('the chosen-item key lets a guest with a picked offer be deleted by cascade', async ({
    db
  }) => {
    // customer, offer and offer_item all cascade, and the offer points back at
    // one of its items. NO ACTION is checked at the end of the statement, when
    // the offer is already gone; RESTRICT would refuse the cascade.
    const { cust, off } = await makeWelcomedOffer({ pick: 0 });

    await db.delete(customer).where(eq(customer.id, cust.id));

    expect(await db.select().from(offerItem).where(eq(offerItem.offerId, off.id))).toEqual([]);
  });
});

/**
 * The plan for the one statement `run` sends, asked with sequential and bitmap
 * scans off: the question is "can the planner read this window from an index,
 * by range?" rather than which plan it prefers on an empty table.
 */
async function planOf(db: TestDb, run: () => Promise<unknown>): Promise<string> {
  const query = vi.spyOn(db.$client, 'query');
  let sent: Parameters<typeof db.$client.query>;
  try {
    await run();
    expect(query).toHaveBeenCalledOnce();
    sent = query.mock.calls[0];
  } finally {
    // Restoring clears the recorded calls, so they are read first.
    query.mockRestore();
  }
  const [text, params] = sent;
  // `set local` inside a transaction: the suite shares one PGlite connection
  // across files, so a bare `set` would cripple the planner for everything after.
  return db.$client.transaction(async (tx) => {
    await tx.exec('set local enable_seqscan = off; set local enable_bitmapscan = off;');
    const plan = await tx.query<{ 'QUERY PLAN': string }>(`explain ${text}`, params);
    return plan.rows.map((row) => row['QUERY PLAN']).join('\n');
  });
}

describe('the indexes the hourly sequence drains through', () => {
  // The review request and the invite order by `least(clicked_at, redeemed_at)`
  // since migration 0031, so they read `offer_engaged_idx`, not the click index.
  test.for([
    { kind: 'reminder', index: 'offer_unclicked_issued_idx', clock: 'issued_at >' },
    {
      kind: 'review-request',
      index: 'offer_engaged_idx',
      clock: 'LEAST(clicked_at, redeemed_at) >'
    },
    {
      kind: 'referral-invite',
      index: 'offer_engaged_idx',
      clock: 'LEAST(clicked_at, redeemed_at) >'
    }
  ] as const)(
    'reads the $kind window by range from $index',
    async ({ kind, index, clock }, { db }) => {
      const plan = await planOf(db, () => dueFor(kind, new Date(), { email: true, sms: true }));

      const scan = plan.match(/Index Scan using (\w+) on offer\b.*\n\s*Index Cond: (.*)/);
      expect(scan?.[1]).toBe(index);
      // A range seek on the stage's own clock, not a filter over every engaged offer.
      expect(scan?.[2]).toContain(clock);
    }
  );
});
