import { count, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer } from './db/schema';

/**
 * What is still missing from a restaurant's setup, computed rather than
 * documented.
 *
 * Provisioning is a manual, multi-step process, and three of its fields
 * silently disable a feature when left empty — no error, no failed row,
 * nothing in the admin's way. A written runbook describes the process in
 * general; this says what is outstanding for *this* restaurant, and cannot go
 * stale because nothing about it is written down twice. The rationale for each
 * step lives in docs/provisioning.md.
 *
 * `pausedAt` is deliberately absent: a paused restaurant is in a state the
 * admin chose, already carries its own badge, and is not something to fix.
 *
 * There is deliberately **no "missing welcome campaign" check**, though it
 * looks like the most severe gap of all — a restaurant without one has a
 * broken signup page. It is unreachable: the create route deletes the
 * restaurant row if `ensureWelcomeCampaign` throws, and the save action
 * upserts it back. A query for a state the code prevents is noise.
 */

export type SetupCheckKey =
  | 'address'
  | 'review-link'
  | 'contact-email'
  | 'owner'
  | 'staff-login';

export interface SetupCheck {
  key: SetupCheckKey;
  /** Terse enough for a table cell. */
  label: string;
  /** What silently stops working, for the detail page. */
  consequence: string;
}

export interface SetupInput {
  isDemo: boolean;
  address: string | null;
  googleReviewUrl: string | null;
  contactEmail: string | null;
  hasOwner: boolean;
  hasStaffCredential: boolean;
}

/**
 * Every check, with its copy, in the order they are shown.
 *
 * Configuration first, provisioning second, because a half-provisioned
 * restaurant is obviously unfinished while a fully-provisioned one with no
 * review link looks complete and quietly isn't. `address` leads: it is the
 * only gap with a legal consequence rather than a functional one.
 *
 * The copy lives here rather than in the template so a rule and the sentence
 * explaining it cannot drift apart.
 */
export const SETUP_CHECKS: readonly SetupCheck[] = [
  {
    key: 'address',
    label: 'No postal address',
    consequence:
      "Guest emails carry CustomersFly's address instead of the restaurant's. CAN-SPAM wants the advertiser's, and for a restaurant's offer that is the restaurant."
  },
  {
    key: 'review-link',
    label: 'No review link',
    consequence:
      'No review request will ever be sent. The sequence skips the stage silently — no failed row, nothing to retry.'
  },
  {
    key: 'contact-email',
    label: 'No contact email',
    consequence:
      'A guest who replies to an offer reaches nobody. Our sending address does not receive mail.'
  },
  {
    key: 'owner',
    label: 'No owner invited',
    consequence: 'Nobody at the restaurant can see their results.'
  },
  {
    key: 'staff-login',
    label: 'No staff login',
    consequence:
      'Nobody at the restaurant can redeem an offer — only a CustomersFly admin can.'
  }
];

export type SetupState =
  | { kind: 'demo' }
  | { kind: 'ready' }
  | { kind: 'gaps'; gaps: SetupCheck[] };

/**
 * Structurally typed rather than taking the `restaurant` row, following
 * `sending.ts` — the predicate stays importable from anywhere without dragging
 * the schema behind it.
 *
 * The demo restaurant gets its own verdict rather than an empty gap list. Two
 * of these checks genuinely do not apply to it — it has no owner and no staff
 * credential, because its redemption page is deliberately login-free — and its
 * null address is *correct*, since CustomersFly really is the advertiser for a
 * fictional restaurant. But `DEMO_RESTAURANT` sets a review link and a contact
 * email in code, so "every check is bypassed" would be wrong. Returning `[]`
 * would render as "Ready" and assert the demo is fully provisioned when it has
 * neither an owner nor a staff login — a confident falsehood, which is worse
 * than the staleness this module exists to avoid.
 */
export function setupGaps(input: SetupInput): SetupState {
  if (input.isDemo) return { kind: 'demo' };

  const missing: Record<SetupCheckKey, boolean> = {
    address: !input.address,
    'review-link': !input.googleReviewUrl,
    'contact-email': !input.contactEmail,
    owner: !input.hasOwner,
    'staff-login': !input.hasStaffCredential
  };

  const gaps = SETUP_CHECKS.filter((check) => missing[check.key]);
  return gaps.length === 0 ? { kind: 'ready' } : { kind: 'gaps', gaps };
}

export interface RestaurantActivity {
  vips: number;
  redemptions: number;
  /**
   * Seconds since the most recent signup, or null if nobody has ever signed
   * up. Derived in SQL rather than by comparing a fetched timestamp against
   * the app's clock, for the same reason `jobHealth` does it — the number the
   * page shows and the number the database holds can then never disagree.
   */
  lastSignupAgeSeconds: number | null;
}

export const EMPTY_ACTIVITY: RestaurantActivity = {
  vips: 0,
  redemptions: 0,
  lastSignupAgeSeconds: null
};

/**
 * Signups and redemptions for every restaurant, keyed by id.
 *
 * Two grouped scans rather than one join: `customer` joined to `offer` fans
 * out per offer, so a guest holding three would be counted three times and the
 * signup total would need `count(distinct)` — slower, and easy to get subtly
 * wrong. Each query hits the leftmost prefix of an index it already has
 * (`customer_restaurant_created_idx`, `offer_restaurant_issued_idx`).
 *
 * Unbounded whole-table scans, deliberately unlike the `inArray`-bounded
 * `offerStats` in customers.ts: that one pages through a single restaurant's
 * guests, this one summarises every restaurant CustomersFly has, which is a
 * number that stays small enough to count in full.
 *
 * A restaurant with no guests is absent from the map rather than present with
 * zeroes — callers fall back to `EMPTY_ACTIVITY`.
 *
 * Walking the signup rows alone is complete, and does not need a pass to pick
 * up restaurants that hold offers but no guests: `offer.customerId` is NOT NULL
 * and cascades on delete, so an offer cannot outlive the guest who holds it.
 * Even the demo purge, which deletes guests wholesale, takes their offers with
 * them. A reconciling second loop would be unreachable.
 */
export async function restaurantActivity(): Promise<Map<string, RestaurantActivity>> {
  const [signups, offers] = await Promise.all([
    db
      .select({
        restaurantId: customer.restaurantId,
        vips: count(),
        lastSignupAgeSeconds: sql<number>`extract(epoch from (now() - max(${customer.createdAt})))::int`
      })
      .from(customer)
      .groupBy(customer.restaurantId),
    db
      .select({
        restaurantId: offer.restaurantId,
        redemptions: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)`
      })
      .from(offer)
      .groupBy(offer.restaurantId)
  ]);

  const redemptionsBy = new Map(offers.map((row) => [row.restaurantId, Number(row.redemptions)]));

  return new Map(
    signups.map((row) => [
      row.restaurantId,
      {
        vips: Number(row.vips),
        redemptions: redemptionsBy.get(row.restaurantId) ?? 0,
        lastSignupAgeSeconds: Number(row.lastSignupAgeSeconds)
      }
    ])
  );
}
