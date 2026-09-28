import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerItem,
  offerTemplate,
  partner,
  restaurant,
  restaurantMember,
  reviewCountEntry,
  user
} from '$lib/server/db/schema';
import { generateToken } from '$lib/server/codes';
import { DEFAULT_PER_PAGE, type PageRequest } from '$lib/server/admin-lists';
import { testDb } from './db';

/**
 * Row builders for the DB-backed specs: each inserts and returns the real row
 * and accepts overrides last. Backdate with an override, not a fake clock:
 * `rate-limit.ts` and `purgeDemoData` measure against SQL `now()`, which
 * `vi.setSystemTime` cannot move.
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

/** An account. Supplies its own `id`: `user.id` has no `$defaultFn` because Better Auth generates it. */
export async function makeUser(over: Insert<typeof user> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(user)
    .values({
      id: `user-${i}-${generateToken()}`,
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
      // A real NANP number: `toE164` rejects a lazier fake.
      phone: `+1212555${String(1000 + (i % 9000)).padStart(4, '0')}`,
      emailConsentAt: new Date(),
      unsubscribeToken: `unsub-${i}-${generateToken()}`,
      ...over
    })
    .returning();
  return row;
}

/** A partner code: a key on the restaurant's signup URL. */
export async function makePartner(restaurantId: string, over: Insert<typeof partner> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(partner)
    .values({ restaurantId, name: `Partner ${i}`, key: `partner-${i}`, ...over })
    .returning();
  return row;
}

/** A library offer, owned by no campaign. Pass `campaignId` to make it an automation's. */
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

const AUTOMATION_NAMES = { welcome: 'Welcome', birthday: 'Birthday', referral: 'Refer a friend' };

/**
 * An automation campaign and the ordered set of offers it issues, one entry of
 * `templates` per offer. `channels` stays 'email' although provisioning
 * creates automations on 'both': a spec that texts should say so.
 */
export async function makeAutomation(
  restaurantId: string,
  type: 'welcome' | 'birthday' | 'referral',
  over: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  const db = await testDb();
  const [row] = await db
    .insert(campaign)
    .values({
      restaurantId,
      name: AUTOMATION_NAMES[type],
      type,
      status: 'active',
      channels: 'email',
      ...over,
      // Never on an automation, whatever a caller passes: the CHECK would refuse the row.
      templateId: null
    })
    .returning();

  const made = [];
  for (const [index, template] of templates.entries()) {
    made.push(
      await makeTemplate(restaurantId, {
        campaignId: row.id,
        position: index,
        name: index === 0 ? 'Welcome gift' : `Welcome gift ${index + 1}`,
        ...template
      })
    );
  }
  return { campaign: row, template: made[0], templates: made };
}

/**
 * The welcome campaign and its offer set. `reviewChannels` is pinned to
 * 'email': its production default is 'both', which would put a review text
 * inside every redemption test that never mentioned texting.
 */
export async function makeWelcome(
  restaurantId: string,
  over: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  return makeAutomation(restaurantId, 'welcome', { reviewChannels: 'email', ...over }, templates);
}

/**
 * The referral programme and the reward it pays. On 'email' like every other
 * automation here, although production starts it on 'both'.
 */
export async function makeReferral(
  restaurantId: string,
  over: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  return makeAutomation(
    restaurantId,
    'referral',
    over,
    templates.map((t) => ({ name: 'Refer a friend', description: '$5 off $15', ...t }))
  );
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

/** One gift to put inside a built offer. */
type ItemOver = Insert<typeof offerItem> & { templateId?: string };

/**
 * An offer and the gifts inside it: one `offer_item` per active template in
 * the campaign's set by default, else the attached template, else a fresh
 * library one. `description`, `promoCode` and `orderingUrl` on `over` land on
 * the first gift. Stamping `clickedAt` or `redeemedAt` also records a pick,
 * because in production the door that stamps writes its pick in the same statement.
 */
export async function makeOffer(
  where: {
    restaurantId: string;
    customerId: string;
    campaignId: string;
    runId?: string | null;
    /** Issue from this one template instead of the campaign's set. */
    templateId?: string;
  },
  over: Insert<typeof offer> & {
    description?: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
    /** Which gift the stamped door picked, by index. Defaults to the first. */
    pick?: number;
  } = {},
  items?: ItemOver[]
) {
  const db = await testDb();
  const { description, promoCode, orderingUrl, pick, ...offerOver } = over;
  const [row] = await db
    .insert(offer)
    .values({
      restaurantId: where.restaurantId,
      customerId: where.customerId,
      campaignId: where.campaignId,
      runId: where.runId ?? null,
      token: generateToken(),
      ...offerOver
    })
    .returning();

  const planned: ItemOver[] = items ?? (where.templateId ? [{ templateId: where.templateId }] : []);
  if (planned.length === 0) {
    // The campaign's own set, then its attached template, then a fresh one.
    const owned = await db
      .select({ id: offerTemplate.id })
      .from(offerTemplate)
      .where(and(eq(offerTemplate.campaignId, where.campaignId), isNull(offerTemplate.retiredAt)))
      .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt));
    if (owned.length > 0) {
      planned.push(...owned.map((t) => ({ templateId: t.id })));
    } else {
      const [attached] = await db
        .select({ templateId: campaign.templateId })
        .from(campaign)
        .where(eq(campaign.id, where.campaignId))
        .limit(1);
      planned.push({
        templateId: attached?.templateId ?? (await makeTemplate(where.restaurantId)).id
      });
    }
  }

  const made = [];
  for (const [index, item] of planned.entries()) {
    const templateId = item.templateId ?? (await makeTemplate(where.restaurantId)).id;
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, templateId))
      .limit(1);
    const first = index === 0;
    made.push(
      (
        await db
          .insert(offerItem)
          .values({
            offerId: row.id,
            position: index,
            description: template?.description ?? 'A free starter on your next visit',
            promoCode: template?.promoCode ?? null,
            orderingUrl: template?.orderingUrl ?? null,
            ...(first && description !== undefined ? { description } : {}),
            ...(first && promoCode !== undefined ? { promoCode } : {}),
            ...(first && orderingUrl !== undefined ? { orderingUrl } : {}),
            ...item,
            templateId
          })
          .returning()
      )[0]
    );
  }

  const engaged = row.clickedAt != null || row.redeemedAt != null;
  if (pick !== undefined || engaged) {
    const [picked] = await db
      .update(offer)
      .set({ chosenItemId: made[pick ?? 0].id })
      .where(eq(offer.id, row.id))
      .returning();
    return { ...picked, items: made };
  }
  return { ...row, items: made };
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

/** A Google review count as the refresh job records one, taken at `createdAt`. */
export async function makeReviewReading(
  restaurantId: string,
  count: number,
  createdAt: Date,
  over: Insert<typeof reviewCountEntry> = {}
) {
  const db = await testDb();
  const [row] = await db
    .insert(reviewCountEntry)
    .values({ restaurantId, count, createdAt, rating: 4.5, source: 'places', ...over })
    .returning();
  return row;
}

/** A restaurant with its welcome campaign: everything a signup needs. */
export async function makeSignupRestaurant(
  restaurantOver: Insert<typeof restaurant> = {},
  welcomeOver: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  const rest = await makeRestaurant(restaurantOver);
  const {
    campaign: welcome,
    template,
    templates: offers
  } = await makeWelcome(rest.id, welcomeOver, templates);
  return { rest, welcome, template, offers };
}

/** A restaurant with its welcome campaign and one guest: the prefix almost every flow test needs. */
export async function makeWelcomedGuest(
  restaurantOver: Insert<typeof restaurant> = {},
  customerOver: Insert<typeof customer> = {},
  welcomeOver: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  const scene = await makeSignupRestaurant(restaurantOver, welcomeOver, templates);
  const cust = await makeCustomer(scene.rest.id, customerOver);
  return { ...scene, cust };
}

/**
 * That guest holding their welcome offer. The offer's overrides come first,
 * then the guest's, in `makeWelcomedGuest`'s order.
 */
export async function makeWelcomedOffer(
  offerOver: Parameters<typeof makeOffer>[1] = {},
  ...guest: Parameters<typeof makeWelcomedGuest>
) {
  const scene = await makeWelcomedGuest(...guest);
  const off = await makeOffer(
    { restaurantId: scene.rest.id, customerId: scene.cust.id, campaignId: scene.welcome.id },
    offerOver
  );
  return { ...scene, off };
}

/** The first page, at the size the admin lists use. */
export const FIRST_PAGE: PageRequest = { page: 1, perPage: DEFAULT_PER_PAGE, offset: 0 };

/** Days either side of now, as a Date. */
export function daysFromNow(days: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

/**
 * `n` guests of one restaurant in one multi-row insert, and with `campaignId`
 * an offer each from that campaign (its first active template as the gift),
 * also in one insert per table. For the specs that need a crowd: a page, a
 * cohort, a run's audience. Oldest first, as the jobs select them.
 */
export async function makeCohort(
  where: { restaurantId: string; campaignId?: string },
  opts: { n: number; customer?: Insert<typeof customer>; offer?: Insert<typeof offer> }
) {
  const db = await testDb();
  const customers = await db
    .insert(customer)
    .values(
      Array.from({ length: opts.n }, (_, k) => {
        const i = uniq();
        return {
          restaurantId: where.restaurantId,
          name: `Guest${i}`,
          email: `guest${i}@example.test`,
          phone: `+1212555${String(1000 + (i % 9000)).padStart(4, '0')}`,
          emailConsentAt: new Date(),
          unsubscribeToken: `unsub-${i}-${generateToken()}`,
          // A millisecond apart, so "oldest first" is the insert order.
          createdAt: new Date(Date.now() - (opts.n - k)),
          ...opts.customer
        };
      })
    )
    .returning();
  customers.sort((a, b) => +a.createdAt - +b.createdAt);
  if (!where.campaignId || customers.length === 0) return { customers, offers: [] };

  const [template] = await db
    .select()
    .from(offerTemplate)
    .where(and(eq(offerTemplate.campaignId, where.campaignId), isNull(offerTemplate.retiredAt)))
    .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt))
    .limit(1);
  const gift = template ?? (await makeTemplate(where.restaurantId));
  const campaignId = where.campaignId;
  const offers = await db
    .insert(offer)
    .values(
      customers.map((c) => ({
        restaurantId: where.restaurantId,
        customerId: c.id,
        campaignId,
        token: generateToken(),
        ...opts.offer
      }))
    )
    .returning();
  await db.insert(offerItem).values(
    offers.map((o) => ({
      offerId: o.id,
      position: 0,
      templateId: gift.id,
      description: gift.description,
      promoCode: gift.promoCode,
      orderingUrl: gift.orderingUrl
    }))
  );
  return { customers, offers };
}
