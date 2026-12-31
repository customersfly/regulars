import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import { brand } from '#lib/brand.js';
import { toE164 } from '#lib/phone.js';
import { hasOrderingWay, type Redemption } from '#lib/redemption.js';
import {
  promoCode,
  restaurantProblems,
  type RestaurantField,
  type RestaurantInput,
} from '#lib/validation.js';
import { DAY_MS } from '#lib/wall-clock.js';
import { addDays } from '#lib/dashboard/series.js';
import { createAutomations } from '#lib/server/automations.js';
import { db } from '#lib/server/db/index.js';
import { errorCode } from '#lib/server/error-code.js';
import {
  customer,
  offer,
  restaurant,
  restaurantMember,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { todayInZone } from '#lib/server/time.js';
import { replaceUpload } from '#lib/server/uploads.js';
import { readLogo } from '#lib/server/upload-rules.js';

/** A refusal, field by field in form order, ready for the remote form to report. */
export interface Problems {
  problems: [RestaurantField | 'form', string][];
}

const optional = (value: string | undefined) => value?.trim() || null;

/** The settings form's fields: the provisioning facts. The slug is not among them. */
export type RestaurantSettings = Pick<
  RestaurantInput,
  | 'name'
  | 'timezone'
  | 'address'
  | 'googlePlaceId'
  | 'googleReviewUrl'
  | 'redemption'
  | 'orderingUrl'
  | 'orderingPhone'
>;

function settingsColumns(input: RestaurantSettings) {
  return {
    name: input.name.trim(),
    timezone: input.timezone.trim(),
    address: optional(input.address),
    googlePlaceId: optional(input.googlePlaceId),
    googleReviewUrl: optional(input.googleReviewUrl),
    redemption: input.redemption as Redemption,
    orderingUrl: optional(input.orderingUrl),
    orderingPhone: toE164(input.orderingPhone),
  };
}

/** The settings as stored: the phone in E.164, an empty optional field as null. */
export type StoredSettings = ReturnType<typeof settingsColumns>;

/**
 * Creates a restaurant with its automations in one transaction, the logo stored first so a
 * row never names a missing object. A taken slug is refused by the unique index and answered
 * on the slug's field.
 */
export async function createRestaurant(
  input: RestaurantInput,
  logo?: File,
): Promise<{ id: string } | Problems> {
  const checked = await readLogo(logo);
  const problems: Problems['problems'] = restaurantProblems(input);
  if ('problem' in checked) problems.push(['logo', checked.problem]);
  if (problems.length) return { problems };

  let created: string | undefined;
  let taken = false;
  const insert = (logoKey: string | null) =>
    db().transaction(async (tx) => {
      const [row] = await tx
        .insert(restaurant)
        .values({
          ...settingsColumns(input),
          slug: input.slug.trim().toLowerCase(),
          contactEmail: optional(input.contactEmail)?.toLowerCase() ?? null,
          logoKey,
        })
        .onConflictDoNothing()
        .returning({ id: restaurant.id });
      if (!row) {
        taken = true;
        throw new Error('slug taken');
      }
      await createAutomations(tx, row.id, {
        description: input.offerDescription.trim(),
        promoCode: promoCode(input.welcomePromoCode),
      });
      created = row.id;
    });

  const refusal = (): Problems => ({
    problems: taken
      ? [['slug', 'That signup URL is already taken. Choose another.']]
      : [['form', 'The restaurant could not be created just now. Try again in a moment.']],
  });
  if ('upload' in checked) {
    const failed = await replaceUpload(checked.upload, () => insert(checked.upload.key), null);
    // Not on the logo's field, which the page holds as refused until another file is chosen.
    if (failed === 'store') {
      return {
        problems: [['form', 'The logo could not be stored just now. Try again in a moment.']],
      };
    }
    if (failed) return refusal();
  } else {
    try {
      await insert(null);
    } catch (e) {
      if (!taken) console.error(`restaurants: creating failed: ${errorCode(e)}`);
      return refusal();
    }
  }
  return { id: created! };
}

/** Saves the provisioning facts. A mode with an online door needs an ordering site or phone. */
export async function updateRestaurant(
  id: string,
  input: RestaurantSettings,
): Promise<{ saved: true; stored: StoredSettings } | Problems> {
  const problems = restaurantProblems(input);
  if (problems.length) return { problems };
  const stored = settingsColumns(input);
  await db().update(restaurant).set(stored).where(eq(restaurant.id, id));
  return { saved: true, stored };
}

/** Pauses or resumes every automated send. Pausing a paused restaurant keeps when it stopped. */
export async function setPaused(id: string, paused: boolean): Promise<void> {
  await db()
    .update(restaurant)
    .set({ pausedAt: paused ? sql`coalesce(${restaurant.pausedAt}, now())` : null })
    .where(eq(restaurant.id, id));
}

export type SetupKey = 'ordering' | 'address' | 'review-link' | 'contact-email' | 'owner';

export interface SetupCheck {
  key: SetupKey;
  /** The check named as the gap, for a chip. */
  label: string;
  /** The check named as the thing, under a tick. */
  have: string;
  /** What quietly stops working while it is missing. */
  consequence: string;
  missing: boolean;
}

const CHECKS: Omit<SetupCheck, 'missing'>[] = [
  {
    key: 'ordering',
    have: 'Ordering site or phone',
    label: 'No ordering site or phone',
    consequence:
      'A gift without a link of its own has nowhere to send an order, so its online door has nothing behind it.',
  },
  {
    key: 'address',
    have: 'Postal address',
    label: 'No postal address',
    consequence: `Guest emails carry ${brand.name}’s address instead of the restaurant’s, and the law wants the advertiser’s.`,
  },
  {
    key: 'review-link',
    have: 'Review link',
    label: 'No review link',
    consequence: 'No review request is ever sent. The stage is skipped without a failed row.',
  },
  {
    key: 'contact-email',
    have: 'Reply-to address',
    label: 'No reply-to address',
    consequence:
      'A guest who replies to an offer reaches nobody: the sending address takes no mail.',
  },
  {
    key: 'owner',
    have: 'Owner invited',
    label: 'No owner invited',
    consequence: 'Nobody at the restaurant can see their results.',
  },
];

/**
 * Every setup check with whether it is missing, or null for the demo, which deliberately has
 * no owner and no address. Pausing is a choice, not a gap.
 */
export function setupGaps(
  r: Pick<
    Restaurant,
    | 'isDemo'
    | 'redemption'
    | 'orderingUrl'
    | 'orderingPhone'
    | 'address'
    | 'googleReviewUrl'
    | 'contactEmail'
  >,
  hasOwner: boolean,
): SetupCheck[] | null {
  if (r.isDemo) return null;
  const missing: Record<SetupKey, boolean> = {
    ordering: !hasOrderingWay(r),
    address: !r.address,
    'review-link': !r.googleReviewUrl,
    'contact-email': !r.contactEmail,
    owner: !hasOwner,
  };
  return CHECKS.map((check) => ({ ...check, missing: missing[check.key] }));
}

const SPARK_DAYS = 7;

/**
 * Every restaurant, or those in `ids` (the owner's chooser), with what the cards show: setup
 * gaps and activity (guests, signups on each of the last seven local days, clicked offers).
 */
export async function restaurantCards(ids?: readonly string[]) {
  // Eight UTC days cover seven local ones in any zone.
  const since = new Date(Date.now() - (SPARK_DAYS + 1) * DAY_MS);
  const localDay = sql<string>`to_char(${customer.createdAt} at time zone ${restaurant.timezone}, 'YYYY-MM-DD')`;
  const only = ids ? inArray(restaurant.id, [...ids]) : undefined;
  const [rows, owned, guests, clicks, days] = await Promise.all([
    db().select().from(restaurant).where(only).orderBy(asc(restaurant.name)),
    db().selectDistinct({ id: restaurantMember.restaurantId }).from(restaurantMember),
    db()
      .select({ id: customer.restaurantId, n: count() })
      .from(customer)
      .groupBy(customer.restaurantId),
    db()
      .select({ id: offer.restaurantId, n: count(offer.clickedAt) })
      .from(offer)
      .groupBy(offer.restaurantId),
    db()
      .select({ id: restaurant.id, day: localDay, n: count() })
      .from(customer)
      .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
      .where(and(gte(customer.createdAt, since), only))
      .groupBy(restaurant.id, localDay),
  ]);
  const owners = new Set(owned.map((o) => o.id));
  const tally = (list: { id: string; n: number }[]) => new Map(list.map((r) => [r.id, r.n]));
  const [guestCount, clickCount] = [tally(guests), tally(clicks)];
  const perDay = new Map(days.map((d) => [`${d.id} ${d.day}`, d.n]));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    logoKey: r.logoKey,
    paused: r.pausedAt !== null,
    isDemo: r.isDemo,
    setup: setupGaps(r, owners.has(r.id)),
    vips: guestCount.get(r.id) ?? 0,
    clicks: clickCount.get(r.id) ?? 0,
    signupDays: lastDays(r.timezone).map((day) => perDay.get(`${r.id} ${day}`) ?? 0),
  }));
}

export type RestaurantCardData = Awaited<ReturnType<typeof restaurantCards>>[number];

/** The last seven local dates in `zone`, oldest first, as `YYYY-MM-DD`. */
function lastDays(zone: string): string[] {
  // Back by calendar days: 24 hours before 23:30 can be the same day when the clocks change.
  const today = todayInZone(new Date(), zone).date;
  return Array.from({ length: SPARK_DAYS }, (_, i) => addDays(today, i + 1 - SPARK_DAYS));
}

/**
 * Where a card sits in the console's list, lower first: failed sends, then setup gaps, then
 * the rest, the demo last. Stable sorting keeps each band in name order.
 */
export function attention(card: { failedSends: number; setup: SetupCheck[] | null }): number {
  if (card.failedSends > 0) return 0;
  if (card.setup === null) return 3;
  return card.setup.some((check) => check.missing) ? 1 : 2;
}
