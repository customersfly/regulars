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

/** A partner code — a key on the restaurant's signup URL (decisions.md §53). */
export async function makePartner(restaurantId: string, over: Insert<typeof partner> = {}) {
  const db = await testDb();
  const i = uniq();
  const [row] = await db
    .insert(partner)
    .values({ restaurantId, name: `Partner ${i}`, key: `partner-${i}`, ...over })
    .returning();
  return row;
}

/**
 * A library offer — one a broadcast can attach, owned by no campaign.
 *
 * Pass `campaignId` to make it an automation's instead; `makeAutomation` is the
 * builder that does that, and the one to reach for.
 */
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
 * An automation campaign and the ordered set of offers it issues.
 *
 * The offers point at the campaign (`offer_template.campaign_id`) and the
 * campaign's own `template_id` stays null — a CHECK enforces that on
 * automations, so a fixture that fills it in fails loudly rather than building
 * a row no query finds.
 *
 * `templates` is one entry per offer, defaulting to a single offer. Pass
 * several for the case this whole shape exists for: a welcome that hands a
 * guest more than one gift.
 *
 * `channels` stays 'email' even though provisioning now creates automations on
 * 'both': a spec that texts should say so, rather than inheriting a send it
 * never mentions. The specs that care pass `{ channels: 'both' }`. Everything
 * else is left at its column default, so a spec asserting one reads the
 * production value.
 */
export async function makeAutomation(
  restaurantId: string,
  type: 'welcome' | 'birthday',
  over: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  const db = await testDb();
  const [row] = await db
    .insert(campaign)
    .values({
      restaurantId,
      name: type === 'welcome' ? 'Welcome' : 'Birthday',
      type,
      status: 'active',
      channels: 'email',
      ...over,
      // Never on an automation, whatever a caller passes: its offers point the
      // other way, and the CHECK would refuse the row.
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
 * The welcome campaign and its offer set — the pair almost every spec needs.
 *
 * `reviewChannels` is pinned to 'email' here and not in `makeAutomation`: the
 * review stage is the welcome offer's alone, and its production default is
 * 'both', which would put a review text inside every redemption test that
 * never mentioned texting. On a birthday row the column means nothing, so it
 * is left at the default a spec asserting it should see.
 */
export async function makeWelcome(
  restaurantId: string,
  over: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  return makeAutomation(restaurantId, 'welcome', { reviewChannels: 'email', ...over }, templates);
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
 * An offer, and the gifts inside it.
 *
 * The gifts come from the campaign's own offer set by default — one
 * `offer_item` per active template, which is what a real issue does — so a spec
 * that built a welcome with three offers gets an offer with three gifts without
 * saying so again. A campaign with no set of its own (a broadcast) uses its
 * attached template, and one with neither gets a library template minted for
 * it, because an offer with no gifts is a state nothing can produce.
 *
 * `description`, `promoCode` and `orderingUrl` are accepted on `over` even
 * though they are the *item's* columns now, and land on the first gift. Nearly
 * every spec that names one means "the gift this guest was given", and reading
 * `makeOffer(..., { description: 'A free tiramisù' })` is clearer than a third
 * positional argument for the common case.
 *
 * Stamping `clickedAt` or `redeemedAt` also records a pick — the first gift, or
 * the one `pick` names — because in production the door that stamps an offer
 * writes its pick in the same statement, and a fixture engaged with no pick
 * would be testing a state the code cannot reach.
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
      token: generateOfferToken(),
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

  // The pick. In production an engaged offer always has one, written by the
  // door that stamped it, so a fixture that stamps a door picks the first gift
  // unless it names another with `pick`.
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
  welcomeOver: Insert<typeof campaign> = {},
  templates: Insert<typeof offerTemplate>[] = [{}]
) {
  const rest = await makeRestaurant(restaurantOver);
  const {
    campaign: welcome,
    template,
    templates: offers
  } = await makeWelcome(rest.id, welcomeOver, templates);
  const cust = await makeCustomer(rest.id, customerOver);
  return { rest, welcome, template, offers, cust };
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
