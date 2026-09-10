import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeMember,
  makePartner,
  makeRestaurant,
  makeRun,
  makeTemplate,
  makeUser,
  makeWelcome
} from '../../../tests/support/seed';
import { uniqueViolationConstraint } from '../validation';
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

/**
 * The constraints, exercised directly.
 *
 * These are the rules the application code is written to lean on — "one live
 * offer per send", "one claim per recipient per run", "a run belongs to its
 * campaign". Every one of them is enforced by Postgres rather than by a check
 * in TypeScript, precisely so that a code path nobody thought of cannot get
 * round it. Testing them anywhere but against real Postgres would be testing
 * the mock.
 */

/** Runs `fn` and returns the constraint a 23505 named, or throws anything else. */
async function violation(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    const constraint = uniqueViolationConstraint(e);
    if (constraint !== null) return constraint;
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
    // The NAME is load-bearing: the signup flow tells this race apart from a
    // token collision by matching on it, and renaming the index would turn
    // the adopt path into three wasted retries and a 500.
    expect(constraint).toContain('offer_customer_active');
  });

  it('keeps the slot taken after the link is clicked — nothing ever frees it', async () => {
    // A tracked ordering link has no state that could open the slot again: a
    // click does not spend it and nothing expires. Re-dropping to the same
    // audience takes a new run, never a second offer on an old one.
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
    // A redeemed gift is a spent gift, not a vacated one: the guest has had
    // this send's offer, and a second welcome offer minted into the freed
    // slot would be exactly the double welcome the index exists to prevent.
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
    // This is what makes a repeating automation possible at all: a birthday
    // campaign is one permanent row, and its 2027 run must not collide with
    // the offer it issued in 2026.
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
    // A guest may hold their welcome gift and a broadcast offer at once; the
    // welcome has no run and falls back to its campaign id.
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
    // The other half of "one welcome offer per person": the email index alone
    // let anyone rejoin on a fresh address with the number they already gave.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { phone: '+12125550123' });

    const constraint = await violation(() =>
      makeCustomer(rest.id, { phone: '+12125550123', email: 'other@example.test' })
    );
    // The signup flow's 23505 handler matches on the prefix both customer
    // indexes share, so the name is load-bearing here as it is for offers.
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

    // A different stage, and a different channel, are different sends.
    await makeMessage(where, { kind: 'review-request' });
    await makeMessage(where, { kind: 'reminder', channel: 'sms' });
  });

  it('exempts the welcome send, where two rows can both be true', async () => {
    // A guest who submits the signup form twice really was emailed twice, and
    // the ledger has to be able to say so. This exemption is also why the
    // retry path needs its own winner-among-siblings rule.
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
    // A text is a separate claim from an email.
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
    // Precisely what `campaign_run_live_uq` above cannot do. That one frees the
    // slot the moment a run completes; a daily automation needs the day itself
    // to stay taken, or the next tick starts a second run and mails everyone
    // twice — both dedup indexes key on `run_id`, so a new run looks like new
    // work to all of them.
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
    // Broadcasts set no key. Nulls are distinct in a btree anyway; the partial
    // predicate is there to keep them out of the index entirely.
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
    // The arbiter `ensureCampaign`'s ON CONFLICT infers. Without it a duplicate
    // birthday campaign could exist, and one guest could then hold two live
    // birthday offers — `offer_customer_active_uq` keys on the campaign.
    const db = await testDb();
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const birthday = {
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      templateId: template.id,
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
    const template = await makeTemplate(rest.id);
    await db.insert(campaign).values({
      restaurantId: rest.id,
      type: 'birthday',
      name: 'Birthday offer',
      templateId: template.id,
      status: 'draft'
    });

    expect(await db.select().from(campaign)).toHaveLength(2);
  });
});

describe('campaign_partner_key_uq', () => {
  beforeEach(resetDb);

  it('allows one partner sign per key per restaurant', async () => {
    // What makes `/{slug}/vip/{key}` name one row. A second row on one key
    // would make a printed sign ambiguous — which offer the guest got would
    // depend on row order.
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'main-street-barber' });

    expect(
      await violation(() => makePartner(rest.id, { key: 'main-street-barber' }))
    ).toContain('campaign_partner_key');
  });

  it('lets one restaurant have as many signs as it has partners', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'main-street-barber' });
    await makePartner(rest.id, { key: 'iron-works-gym' });

    const db = await testDb();
    const rows = await db.select().from(campaign);
    expect(rows).toHaveLength(2);
  });

  it('scopes the key to the restaurant, so two restaurants may share a partner', async () => {
    // A barber on the corner may hang a sign for both restaurants on the
    // street; the URLs differ by slug, so the keys need not.
    const a = await makeRestaurant();
    const b = await makeRestaurant();
    await makePartner(a.id, { key: 'main-street-barber' });
    const second = await makePartner(b.id, { key: 'main-street-barber' });

    expect(second.campaign.id).toBeTypeOf('string');
  });

  it('leaves every other campaign type free of it', async () => {
    // The index is partial on `type = 'partner'`, and every other row has a
    // null key — which would collide on a non-partial index in Postgres only
    // if nulls were equal, but the predicate is what makes that irrelevant.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeBroadcast(rest.id);
    await makeBroadcast(rest.id);

    const db = await testDb();
    expect(await db.select().from(campaign)).toHaveLength(3);
  });
});

describe('composite foreign keys', () => {
  beforeEach(resetDb);

  it('refuses an offer citing a run from another campaign', async () => {
    // Without this the active-offer index, which keys on coalesce(run, campaign),
    // would silently file the row in the wrong bucket.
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
    // Feb 29 is allowed: the column stores no year, so it is always a valid date.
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
    // A month without a day is not a date. The constraint says so with a
    // leading `(month is null) = (day is null)`, because the obvious spelling
    // — `(both null) OR (both in range)` — evaluates to NULL for a half pair,
    // and a CHECK rejects only on an explicit FALSE. That version shipped from
    // the first migration and let this through until it was found here; no row
    // ever took the opening, since the signup validates both-or-neither before
    // inserting.
    const rest = await makeRestaurant();
    await expect(makeCustomer(rest.id, { birthdayMonth: 6, birthdayDay: null })).rejects.toThrow();
    await expect(makeCustomer(rest.id, { birthdayMonth: null, birthdayDay: 12 })).rejects.toThrow();
  });

  it('constrains a broadcast to its own statuses while leaving an automation alone', async () => {
    const rest = await makeRestaurant();
    await expect(makeBroadcast(rest.id, { status: 'active' })).rejects.toThrow();
    // 'active' is exactly what a welcome campaign is.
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
    // Broadcasts are unlimited.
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
    // Signing up at a second restaurant is a different membership.
    const elsewhere = await makeCustomer(b.id, { email: 'guest@example.test' });
    expect(elsewhere.id).toBeTypeOf('string');
  });

  it('keeps offer tokens globally unique', async () => {
    // The /go redirect looks up by bare token, so it cannot be per-restaurant.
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
    // What the old `user.restaurant_id` could not do: it carried no foreign
    // key at all, so deleting a restaurant left its accounts pointing at an id
    // that no longer existed — still able to sign in, reaching nothing.
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const db = await testDb();
    await db.delete(restaurant);

    expect(await db.select().from(restaurantMember)).toHaveLength(0);
    // The account itself survives — it may hold other memberships, and one
    // restaurant closing is not a reason to delete a person's login.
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
    // Granting access twice is the same access, and a duplicate would show the
    // owner twice everywhere the admin lists them.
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
    // The history stays attached to what produced it.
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

/**
 * The hourly sequence's two due queries are *global* — every restaurant at
 * once, windowed on a date and ordered by it — and it re-runs them after every
 * page it drains, up to ~98 times an invocation. An unindexed one is not merely
 * slow there: the scan comes out of the same deadline the sends need, so it is
 * sends that do not happen (decisions.md §25).
 *
 * Asked with sequential scans disabled, so the question is "can the planner
 * serve this from an index at all?" rather than "which does it prefer on an
 * empty table". A `Sort` in the plan is the other half of the answer: the index
 * has to satisfy the `order by` too, or every page sorts the whole window.
 */
describe('the indexes the hourly sequence drains through', () => {
  beforeEach(resetDb);

  async function planFor(where: ReturnType<typeof sql>, orderBy: string) {
    const db = await testDb();
    // `set local`, inside a transaction, and the local matters: the suite shares
    // one PGlite connection across every file a worker runs (see support/db.ts),
    // so a bare `set` leaves the planner crippled for everything that runs
    // after this file — which is how it first shipped, and the suite duly
    // failed somewhere else entirely.
    return db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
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
