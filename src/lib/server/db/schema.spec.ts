import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeMember,
  makeRestaurant,
  makeRun,
  makeUser,
  makeWelcome
} from '../../../tests/support/seed';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  restaurant,
  restaurantMember,
  user
} from './schema';

/** Runs `fn` and returns the constraint a 23505 named, or throws anything else. */
async function violation(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    // Drizzle wraps the driver's error; PGlite puts the constraint name on it.
    const cause = (e as { cause?: { code?: string; constraint?: string } }).cause;
    if (cause?.code === '23505') return cause.constraint ?? '';
    throw e;
  }
  throw new Error('expected a unique violation, but the statement succeeded');
}

describe('offer_customer_active_uq', () => {
  beforeEach(resetDb);

  it('allows only one offer per customer per send', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const constraint = await violation(() =>
      makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id })
    );
    // The name is load-bearing: the signup flow tells this race apart from a
    // token collision by matching on it.
    expect(constraint).toContain('offer_customer_active');
  });

  it('keeps the slot taken after the link is clicked — nothing ever frees it', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    const constraint = await violation(() =>
      makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id })
    );
    expect(constraint).toContain('offer_customer_active');
  });

  it('keeps the slot taken after an in-store redemption too', async () => {
    // A redeemed gift is spent, not vacated.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );

    const constraint = await violation(() =>
      makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id })
    );
    expect(constraint).toContain('offer_customer_active');
  });

  it('keys on the run, so two sends of one campaign do not collide', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const cust = await makeCustomer(rest.id);
    const runA = await makeRun(broadcast.id, { status: 'done' });
    const runB = await makeRun(broadcast.id);

    const a = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: runA.id
    });
    const b = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: runB.id
    });
    expect(a.id).not.toBe(b.id);
  });

  it('still blocks a second offer within one run', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const cust = await makeCustomer(rest.id);
    const run = await makeRun(broadcast.id);
    const where = {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    };
    await makeOffer(where);
    expect(await violation(() => makeOffer(where))).toContain('offer_customer_active');
  });

  it('puts a welcome offer and a broadcast offer in different buckets', async () => {
    // The welcome has no run and falls back to its campaign id.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);

    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
    const second = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    expect(second.id).toBeTypeOf('string');
  });
});

describe('customer_restaurant_phone_uq', () => {
  beforeEach(resetDb);

  it('allows one guest per number per restaurant', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { phone: '+12125550123' });

    const constraint = await violation(() =>
      makeCustomer(rest.id, { phone: '+12125550123', email: 'other@example.test' })
    );
    // The signup flow's 23505 handler matches on the prefix both customer indexes share.
    expect(constraint).toContain('customer_restaurant_');
  });

  it('lets one person be a guest of two restaurants on one number', async () => {
    const a = await makeRestaurant();
    const b = await makeRestaurant();
    await makeCustomer(a.id, { phone: '+12125550123' });
    const second = await makeCustomer(b.id, { phone: '+12125550123' });
    expect(second.id).toBeTypeOf('string');
  });
});

describe('restaurant_redemption_valid', () => {
  beforeEach(resetDb);

  it('takes only the three modes', async () => {
    const rest = await makeRestaurant({ redemption: 'both' });
    expect(rest.redemption).toBe('both');
    const db = await testDb();
    const [row] = await db
      .select()
      .from(restaurant)
      .where(sql`id = ${rest.id}`);
    expect(row.redemption).toBe('both');

    await expect(makeRestaurant({ redemption: 'counter' as never })).rejects.toThrow();
  });
});

describe('message_scheduled_send_uq', () => {
  beforeEach(resetDb);

  it('allows one scheduled send per stage per offer per channel', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const where = {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    };

    await makeMessage(where, { kind: 'reminder' });
    expect(await violation(() => makeMessage(where, { kind: 'reminder' }))).toContain(
      'message_scheduled_send'
    );

    await makeMessage(where, { kind: 'review-request' });
    await makeMessage(where, { kind: 'reminder', channel: 'sms' });
  });

  it('exempts the welcome send, where two rows can both be true', async () => {
    // A guest who submits the form twice really was emailed twice.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const where = {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    };

    const first = await makeMessage(where, { kind: 'initial' });
    const second = await makeMessage(where, { kind: 'initial' });
    expect(second.id).not.toBe(first.id);
  });

  it('leaves offer-less rows unconstrained, since NULLs are distinct', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const cust = await makeCustomer(rest.id);
    const where = { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id };

    await makeMessage(where, { kind: 'reminder' });
    const second = await makeMessage(where, { kind: 'reminder' });
    expect(second.id).toBeTypeOf('string');
  });
});

describe('message_broadcast_claim_uq', () => {
  beforeEach(resetDb);

  it('allows one claim per recipient per run per channel', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);
    const where = {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    };

    await makeMessage(where);
    expect(await violation(() => makeMessage(where))).toContain('message_broadcast_claim');
    await makeMessage(where, { channel: 'sms' });
  });

  it('does not constrain rows that belong to no run', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const where = { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id };

    await makeMessage(where);
    const second = await makeMessage(where);
    expect(second.id).toBeTypeOf('string');
  });
});

describe('campaign_run_live_uq', () => {
  beforeEach(resetDb);

  it('allows only one running run per campaign', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(broadcast.id);
    expect(await violation(() => makeRun(broadcast.id))).toContain('campaign_run_live');
  });

  it('lets a finished run sit alongside a new one', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(broadcast.id, { status: 'done' });
    await makeRun(broadcast.id, { status: 'cancelled' });
    const live = await makeRun(broadcast.id);
    expect(live.status).toBe('running');
  });
});

describe('campaign_run_key_uq', () => {
  beforeEach(resetDb);

  it('allows one run per campaign per key, even after it finishes', async () => {
    // A daily automation needs the day itself to stay taken, or the next tick
    // starts a second run and both dedup indexes see new work.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(broadcast.id, { status: 'done', runKey: '2026-07-30' });

    expect(await violation(() => makeRun(broadcast.id, { runKey: '2026-07-30' }))).toContain(
      'campaign_run_key'
    );
  });

  it('lets the next day through', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(broadcast.id, { status: 'done', runKey: '2026-07-30' });

    const tomorrow = await makeRun(broadcast.id, { runKey: '2026-07-31' });
    expect(tomorrow.runKey).toBe('2026-07-31');
  });

  it('leaves keyless runs alone', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(broadcast.id, { status: 'done' });
    await makeRun(broadcast.id, { status: 'done' });

    const third = await makeRun(broadcast.id);
    expect(third.runKey).toBeNull();
  });
});

describe('campaign_birthday_uq', () => {
  beforeEach(resetDb);

  it('allows only one birthday campaign per restaurant', async () => {
    // The arbiter `upsertAutomation`'s ON CONFLICT infers.
    const db = await testDb();
    const rest = await makeRestaurant();
    // No `templateId`: `campaign_template_broadcast_only` refuses an automation row that fills it in.
    const birthday = {
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      status: 'draft'
    };
    await db.insert(campaign).values(birthday);

    expect(await violation(() => db.insert(campaign).values(birthday))).toContain(
      'campaign_birthday'
    );
  });

  it('does not stop a restaurant having a welcome campaign too', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    const db = await testDb();
    await db.insert(campaign).values({
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      status: 'draft'
    });

    expect(await db.select().from(campaign)).toHaveLength(2);
  });
});

describe('composite foreign keys', () => {
  beforeEach(resetDb);

  it('refuses an offer citing a run from another campaign', async () => {
    // Without this the active-offer index would file the row in the wrong bucket.
    const rest = await makeRestaurant();
    const a = await makeBroadcast(rest.id, { status: 'sending' });
    const b = await makeBroadcast(rest.id, { status: 'sending' });
    const runOfB = await makeRun(b.id);
    const cust = await makeCustomer(rest.id);

    await expect(
      makeOffer({
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: a.id,
        runId: runOfB.id
      })
    ).rejects.toThrow();
  });

  it('refuses a message citing a run from another campaign', async () => {
    const rest = await makeRestaurant();
    const a = await makeBroadcast(rest.id, { status: 'sending' });
    const b = await makeBroadcast(rest.id, { status: 'sending' });
    const runOfB = await makeRun(b.id);
    const cust = await makeCustomer(rest.id);

    await expect(
      makeMessage({
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: a.id,
        runId: runOfB.id
      })
    ).rejects.toThrow();
  });

  it('is inert while the run is null, which is every non-broadcast row', async () => {
    // MATCH SIMPLE: a composite FK with any NULL column is not enforced.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const row = await makeMessage({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    expect(row.runId).toBeNull();
  });
});

describe('check constraints', () => {
  beforeEach(resetDb);

  it('accepts a real calendar birthday and refuses an impossible one', async () => {
    const rest = await makeRestaurant();
    // Feb 29 is allowed: the column stores no year.
    await makeCustomer(rest.id, { birthdayMonth: 2, birthdayDay: 29 });
    await expect(makeCustomer(rest.id, { birthdayMonth: 2, birthdayDay: 30 })).rejects.toThrow();
    await expect(makeCustomer(rest.id, { birthdayMonth: 13, birthdayDay: 1 })).rejects.toThrow();
    await expect(makeCustomer(rest.id, { birthdayMonth: 4, birthdayDay: 31 })).rejects.toThrow();
  });

  it('accepts no birthday at all, which is the ordinary case', async () => {
    const rest = await makeRestaurant();
    const none = await makeCustomer(rest.id);
    expect(none.birthdayMonth).toBeNull();
    expect(none.birthdayDay).toBeNull();
  });

  it('refuses half a birthday, in either direction', async () => {
    // The CHECK leads with `(month is null) = (day is null)`: the obvious
    // `(both null) OR (both in range)` evaluates to NULL for a half pair, and a
    // CHECK rejects only on an explicit FALSE.
    const rest = await makeRestaurant();
    await expect(makeCustomer(rest.id, { birthdayMonth: 6, birthdayDay: null })).rejects.toThrow();
    await expect(makeCustomer(rest.id, { birthdayMonth: null, birthdayDay: 12 })).rejects.toThrow();
  });

  it('constrains a broadcast to its own statuses while leaving an automation alone', async () => {
    const rest = await makeRestaurant();
    await expect(makeBroadcast(rest.id, { status: 'active' })).rejects.toThrow();
    const { campaign: welcome } = await makeWelcome(rest.id);
    expect(welcome.status).toBe('active');
  });
});

describe('per-restaurant uniqueness', () => {
  beforeEach(resetDb);

  it('allows one welcome campaign per restaurant', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await expect(makeWelcome(rest.id)).rejects.toThrow();
    await makeBroadcast(rest.id);
    await makeBroadcast(rest.id);
  });

  it('allows one customer per email per restaurant, but the same guest at two', async () => {
    const a = await makeRestaurant();
    const b = await makeRestaurant();
    await makeCustomer(a.id, { email: 'guest@example.test' });
    expect(await violation(() => makeCustomer(a.id, { email: 'guest@example.test' }))).toContain(
      'customer_restaurant_email'
    );
    const elsewhere = await makeCustomer(b.id, { email: 'guest@example.test' });
    expect(elsewhere.id).toBeTypeOf('string');
  });

  it('keeps offer tokens globally unique', async () => {
    // /go looks up by bare token.
    const a = await makeRestaurant();
    const b = await makeRestaurant();
    const { campaign: wa } = await makeWelcome(a.id);
    const { campaign: wb } = await makeWelcome(b.id);
    const ca = await makeCustomer(a.id);
    const cb = await makeCustomer(b.id);
    const first = await makeOffer({ restaurantId: a.id, customerId: ca.id, campaignId: wa.id });

    await expect(
      makeOffer(
        { restaurantId: b.id, customerId: cb.id, campaignId: wb.id },
        { token: first.token }
      )
    ).rejects.toThrow();
  });
});

describe('cascades and restrictions', () => {
  beforeEach(resetDb);

  it('takes a restaurant’s memberships with it', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const db = await testDb();
    await db.delete(restaurant);

    expect(await db.select().from(restaurantMember)).toHaveLength(0);
    // The account survives: it may hold other memberships.
    expect(await db.select().from(user)).toHaveLength(1);
  });

  it('takes an account’s memberships with it', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const db = await testDb();
    await db.delete(user);

    expect(await db.select().from(restaurantMember)).toHaveLength(0);
    expect(await db.select().from(restaurant)).toHaveLength(1);
  });

  it('refuses the same account the same restaurant twice', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    await expect(makeMember(owner.id, rest.id)).rejects.toThrow();
  });

  it('refuses a membership pointing at nothing', async () => {
    const owner = await makeUser();
    await expect(makeMember(owner.id, 'no-such-restaurant')).rejects.toThrow();
  });

  it('takes a customer’s offers and messages with them', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    await makeMessage({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });

    const db = await testDb();
    await db.delete(customer);
    expect(await db.select().from(offer)).toHaveLength(0);
    expect(await db.select().from(message)).toHaveLength(0);
  });

  it('refuses to delete a campaign that has issued offers', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const db = await testDb();
    await expect(db.delete(campaign)).rejects.toThrow();
  });

  it('refuses to delete a run that a message cites', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);
    await makeMessage({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    const db = await testDb();
    await expect(db.delete(campaignRun)).rejects.toThrow();
  });
});

// Asked with sequential and bitmap scans disabled, so the question is "can the
// planner read this window from an index, in order, without a sort?" rather
// than which plan it prefers on an empty table.
describe('the indexes the hourly sequence drains through', () => {
  beforeEach(resetDb);

  async function planFor(where: ReturnType<typeof sql>, orderBy: string) {
    const db = await testDb();
    // `set local` inside a transaction: the suite shares one PGlite connection
    // across files, so a bare `set` would cripple the planner for everything after.
    return db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      // A bitmap scan never returns rows in index order, and on an empty table
      // the planner's pick between the two turns on the row-width estimate.
      await tx.execute(sql`set local enable_bitmapscan = off`);
      const rows = await tx.execute<{ 'QUERY PLAN': string }>(
        sql`explain select id from "offer" where `
          .append(where)
          .append(sql.raw(` order by ${orderBy} asc limit 15`))
      );
      return rows.rows.map((r) => r['QUERY PLAN']).join(' ');
    });
  }

  it('reads the reminder window from an index, in order', async () => {
    const plan = await planFor(
      sql`clicked_at is null and issued_at > now() - interval '7 days' and issued_at <= now() - interval '4 days'`,
      'issued_at'
    );
    expect(plan).toContain('offer_unclicked_issued_idx');
    expect(plan).not.toContain('Sort');
  });

  it('reads the review window from an index, in order', async () => {
    const plan = await planFor(
      sql`clicked_at is not null and clicked_at > now() - interval '3 days' and clicked_at <= now() - interval '1 day'`,
      'clicked_at'
    );
    expect(plan).toContain('offer_clicked_idx');
    expect(plan).not.toContain('Sort');
  });
});
