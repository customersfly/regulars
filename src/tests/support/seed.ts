import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerTemplate,
  restaurant
} from '$lib/server/db/schema';
import { generateOfferCode, generateOfferToken } from '$lib/server/codes';
import { testDb } from './db';

/**
 * Row builders for the DB-backed specs.
 *
 * Each one inserts and returns the real row, takes only what it genuinely
 * cannot invent, and accepts overrides last. A test should say what it is
 * about — "this customer opted out", "this offer expired yesterday" — and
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
      codePrefix: `T${i}`,
      offerExpiryDays: 30,
      avgCheckCents: 4200,
      timezone: 'America/New_York',
      isDemo: false,
      googleReviewUrl: 'https://g.page/r/test/review',
      contactEmail: 'hello@test.local',
      ...over
    })
    .returning();
  return row;
}

export async function makeCustomer(restaurantId: string, over: Insert<typeof customer> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(customer)
    .values({
      restaurantId,
      firstName: `Guest${i}`,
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
      expiryDays: 14,
      ...over
    })
    .returning();
  return row;
}

/** The welcome campaign and the template it points at — they always come as a pair. */
export async function makeWelcome(restaurantId: string) {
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
      channels: 'email'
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
      code: `${generateOfferCode('T')}-${uniq()}`,
      description: 'A free starter on your next visit',
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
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
 * A restaurant with a welcome campaign and one customer — the starting point
 * for most flow tests, which care about what happens next rather than about
 * how the guest got there.
 */
export async function makeSignedUpGuest(
  restaurantOver: Insert<typeof restaurant> = {},
  customerOver: Insert<typeof customer> = {}
) {
  const rest = await makeRestaurant(restaurantOver);
  const welcome = await makeWelcome(rest.id);
  const cust = await makeCustomer(rest.id, customerOver);
  return { rest, cust, ...welcome };
}

/** Days either side of now, as a Date — the commonest override in the suite. */
export function daysFromNow(days: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + days * 86_400_000);
}
