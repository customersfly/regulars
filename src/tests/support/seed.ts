import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerTemplate,
  restaurant,
  restaurantMember,
  user
} from '$lib/server/db/schema';
import { generateOfferToken } from '$lib/server/codes';
import { DEFAULT_PER_PAGE, type PageRequest } from '$lib/server/paging';
import { testDb } from './db';

/**
 * Row builders for the DB-backed specs.
 *
 * Each one inserts and returns the real row, takes only what it genuinely
 * cannot invent, and accepts overrides last. A test should say what it is
 * about — "this customer opted out", "this link was clicked yesterday" — and
 * nothing else, so the interesting column is the only one written down.
 *
 * Every timestamp is an ordinary column, so backdating is an override rather
 * than a fake clock. That matters: `rate-limit.ts` and `purgeDemoData` measure
 * against SQL `now()`, which no amount of `vi.setSystemTime` can move.
 */

type Insert<T extends { $inferInsert: unknown }> = Partial<T['$inferInsert']>;

// Only has to be unique inside one test run, not memorable.
let n = 0;
const uniq = () => ++n;

export async function makeRestaurant(over: Insert<typeof restaurant> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(restaurant)
    .values({
      name: `Testaurant ${i}`,
      slug: `testaurant-${i}`,
      timezone: 'America/New_York',
      isDemo: false,
      googleReviewUrl: 'https://g.page/r/test/review',
      orderingUrl: `https://order.test.local/testaurant-${i}`,
      contactEmail: 'hello@test.local',
      ...over
    })
    .returning();
  return row;
}

/**
 * An account. Unlike every other builder this one supplies its own `id` —
 * `user.id` has no `$defaultFn` because Better Auth normally generates it.
 *
 * Takes no restaurant: which restaurants an account reaches is `makeMember`'s
 * job, and an admin legitimately reaches none.
 */
export async function makeUser(over: Insert<typeof user> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(user)
    .values({
      id: `user-${i}-${generateOfferToken()}`,
      name: `Owner ${i}`,
      email: `owner${i}@test.local`,
      role: 'owner',
      ...over
    })
    .returning();
  return row;
}

/** Grants an account access to a restaurant. */
export async function makeMember(userId: string, restaurantId: string) {
  const db = await testDb();
  const [row] = await db.insert(restaurantMember).values({ userId, restaurantId }).returning();
  return row;
}

export async function makeCustomer(restaurantId: string, over: Insert<typeof customer> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(customer)
    .values({
      restaurantId,
      name: `Guest${i}`,
      email: `guest${i}@example.test`,
      // A real NANP number, not just eleven digits: the area code and the
      // exchange must both start 2–9, and 555-01xx is the range reserved for
      // fiction. `toE164` enforces exactly this, so a lazier fake would make
      // every SMS test fail for a reason that has nothing to do with SMS.
      phone: `+1212555${String(1000 + (i % 9000)).padStart(4, '0')}`,
      emailConsentAt: new Date(),
      unsubscribeToken: `unsub-${i}-${generateOfferToken()}`,
      ...over
    })
    .returning();
  return row;
}

export async function makeTemplate(restaurantId: string, over: Insert<typeof offerTemplate> = {}) {
  const db = await testDb();
  const [row] = await db
    .insert(offerTemplate)
    .values({
      restaurantId,
      name: 'Welcome gift',
      description: 'A free starter on your next visit',
      ...over
    })
    .returning();
  return row;
}

/**
 * The welcome campaign and the template it points at — they always come as a
 * pair.
 *
 * `channels` stays 'email' here even though provisioning now creates welcome
 * campaigns on 'both': a spec that texts should say so, rather than inheriting
 * a send it never mentions. The specs that care pass `{ channels: 'both' }`.
 * `reviewChannels` is pinned to 'email' for the same reason — its production
 * default is 'both', which would put a review text inside every redemption
 * test that never mentioned texting.
 */
export async function makeWelcome(restaurantId: string, over: Insert<typeof campaign> = {}) {
  const db = await testDb();
  const template = await makeTemplate(restaurantId);
  const [row] = await db
    .insert(campaign)
    .values({
      restaurantId,
      name: 'Welcome',
      type: 'welcome',
      status: 'active',
      templateId: template.id,
      channels: 'email',
      reviewChannels: 'email',
      ...over
    })
    .returning();
  return { campaign: row, template };
}

/**
 * A partner sign and the template it points at, the same pair `makeWelcome`
 * builds — a restaurant may have many of these, so the key and the name are
 * numbered rather than fixed.
 *
 * `channels` and `reviewChannels` are pinned to 'email' for the reason they are
 * there: production copies them from the welcome campaign, which ships on
 * 'both', and a spec that texts should say so.
 */
export async function makePartner(restaurantId: string, over: Insert<typeof campaign> = {}) {
  const db = await testDb();
  const n = uniq();
  const template = await makeTemplate(restaurantId, {
    name: `Partner gift ${n}`,
    description: 'A free coffee on your next visit'
  });
  const [row] = await db
    .insert(campaign)
    .values({
      restaurantId,
      name: `Partner ${n}`,
      type: 'partner',
      key: `partner-${n}`,
      status: 'active',
      templateId: template.id,
      channels: 'email',
      reviewChannels: 'email',
      ...over
    })
    .returning();
  return { campaign: row, template };
}

/** A broadcast. Pass `templateId` for an offer drop, leave it for an announcement. */
export async function makeBroadcast(restaurantId: string, over: Insert<typeof campaign> = {}) {
  const db = await testDb();
  const [row] = await db
    .insert(campaign)
    .values({
      restaurantId,
      name: `Broadcast ${uniq()}`,
      type: 'broadcast',
      status: 'draft',
      channels: 'email',
      subject: 'Something for you',
      body: 'Come and see us this week.',
      ...over
    })
    .returning();
  return row;
}

export async function makeRun(campaignId: string, over: Insert<typeof campaignRun> = {}) {
  const db = await testDb();
  const [row] = await db
    .insert(campaignRun)
    .values({ campaignId, status: 'running', plannedRecipients: 0, ...over })
    .returning();
  return row;
}

export async function makeOffer(
  where: { restaurantId: string; customerId: string; campaignId: string; runId?: string | null },
  over: Insert<typeof offer> = {}
) {
  const db = await testDb();
  const [row] = await db
    .insert(offer)
    .values({
      restaurantId: where.restaurantId,
      customerId: where.customerId,
      campaignId: where.campaignId,
      runId: where.runId ?? null,
      token: generateOfferToken(),
      description: 'A free starter on your next visit',
      ...over
    })
    .returning();
  return row;
}

export async function makeMessage(
  where: {
    restaurantId: string;
    customerId: string;
    campaignId: string;
    offerId?: string | null;
    runId?: string | null;
    recipient?: string;
  },
  over: Insert<typeof message> = {}
) {
  const db = await testDb();
  const [row] = await db
    .insert(message)
    .values({
      restaurantId: where.restaurantId,
      customerId: where.customerId,
      campaignId: where.campaignId,
      offerId: where.offerId ?? null,
      runId: where.runId ?? null,
      channel: 'email',
      kind: 'initial',
      recipient: where.recipient ?? 'guest@example.test',
      status: 'sent',
      ...over
    })
    .returning();
  return row;
}

/**
 * A restaurant with its welcome campaign and one guest — the three rows almost
 * every flow test needs before it can say anything interesting.
 *
 * Stops there deliberately. What each spec builds on top differs in ways worth
 * seeing at the point of use (a live offer, a failed send, an offer aged four
 * days), so this covers the identical prefix and leaves the interesting part
 * to the caller.
 */
export async function makeWelcomedGuest(
  restaurantOver: Insert<typeof restaurant> = {},
  customerOver: Insert<typeof customer> = {},
  welcomeOver: Insert<typeof campaign> = {}
) {
  const rest = await makeRestaurant(restaurantOver);
  const { campaign: welcome, template } = await makeWelcome(rest.id, welcomeOver);
  const cust = await makeCustomer(rest.id, customerOver);
  return { rest, welcome, template, cust };
}

/**
 * The first page, at the size the admin lists actually use.
 *
 * Most list tests do not care about paging and just need something to pass;
 * the ones that do care build their own with an explicit page number.
 */
export const FIRST_PAGE: PageRequest = { page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 };

/** Days either side of now, as a Date — the commonest override in the suite. */
export function daysFromNow(days: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + days * 86_400_000);
}
