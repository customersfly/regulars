import { and, count, desc, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { csvLocalDate, csvLocalDateTime } from './csv';
import { db } from './db';
import { campaign, customer, offer } from './db/schema';
import { paged, type PageRequest, type Paged } from './paging';
import { endOfDayInZone, offerExpiresAt } from './time';
import { uniqueViolationConstraint } from './validation';

/**
 * One restaurant's offers, and the corrections an admin can make to them.
 *
 * There is no redemption table — a redemption is `offer.redeemedAt` plus the
 * `offer.checkAmountCents` staff typed in afterwards, so correcting one is
 * correcting those two columns on the offer.
 *
 * As in `customers.ts`, `restaurantId` is the first argument and goes into
 * every WHERE including the UPDATEs. The offer id necessarily arrives from a
 * form body — it names a row, not a route — so the restaurant predicate in the
 * mutation itself *is* the tenancy boundary, not a lookup we then trust.
 *
 * `offer.token` is never selected. It is the unguessable handle for the guest's
 * own /offer/<token> page, so an export carrying it would be a spreadsheet of
 * working offer links.
 */

export type OfferFilter = 'all' | 'redeemed' | 'unredeemed' | 'expired';

export const OFFER_FILTERS: OfferFilter[] = ['all', 'redeemed', 'unredeemed', 'expired'];

export function parseFilter(value: string | null): OfferFilter {
  return OFFER_FILTERS.includes(value as OfferFilter) ? (value as OfferFilter) : 'all';
}

export interface OfferRow {
  id: string;
  code: string;
  description: string;
  issuedAt: Date;
  expiresAt: Date;
  redeemedAt: Date | null;
  checkAmountCents: number | null;
  customerId: string;
  firstName: string;
  email: string;
  campaignName: string;
}

function filterWhere(filter: OfferFilter, now: Date) {
  switch (filter) {
    case 'redeemed':
      return isNotNull(offer.redeemedAt);
    case 'unredeemed':
      return and(isNull(offer.redeemedAt), gt(offer.expiresAt, now));
    // Expired means "the guest can no longer use it", so a redeemed offer past
    // its date is not expired — it was used.
    case 'expired':
      return and(isNull(offer.redeemedAt), lte(offer.expiresAt, now));
    default:
      return undefined;
  }
}

/** A page of offers, newest issued first. */
export async function listOffers(
  restaurantId: string,
  req: PageRequest,
  filter: OfferFilter,
  now: Date = new Date()
): Promise<Paged<OfferRow>> {
  const where = and(eq(offer.restaurantId, restaurantId), filterWhere(filter, now));

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: offer.id,
        code: offer.code,
        description: offer.description,
        issuedAt: offer.issuedAt,
        expiresAt: offer.expiresAt,
        redeemedAt: offer.redeemedAt,
        checkAmountCents: offer.checkAmountCents,
        customerId: offer.customerId,
        firstName: customer.firstName,
        email: customer.email,
        campaignName: campaign.name
      })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .innerJoin(campaign, eq(offer.campaignId, campaign.id))
      .where(where)
      .orderBy(desc(offer.issuedAt))
      .limit(req.perPage)
      .offset(req.offset),
    db.select({ total: count() }).from(offer).where(where)
  ]);

  return paged(rows, Number(totals?.total ?? 0), req);
}

export type UndoResult = { ok: true } | { ok: false; reason: 'not-redeemed' | 'slot-taken' };

/**
 * Undoes a redemption staff recorded by mistake.
 *
 * Clears the check amount as well as the timestamp, for three reasons that all
 * point the same way. Both owner dashboards sum `check_amount_cents` with no
 * `redeemed_at` filter, so leaving it would keep counting revenue for an offer
 * nobody redeemed. `recordCheck` on the redeem page is guarded on the column
 * being null, so clearing it is what lets staff type the right number after
 * re-redeeming. And an amount on an unredeemed offer is simply not a fact.
 *
 * The 23505 is real, not defensive: clearing `redeemed_at` moves the row back
 * *into* `offer_customer_active_uq`, so if the guest has since been issued
 * another offer from the same send, that slot is occupied. Matching on the bare
 * error rather than the constraint name is right here specifically — this
 * statement touches only these two columns, so no other unique index can fire,
 * and the name is missing entirely when the driver doesn't report it.
 */
export async function undoRedemption(restaurantId: string, offerId: string): Promise<UndoResult> {
  try {
    const [row] = await db
      .update(offer)
      .set({ redeemedAt: null, checkAmountCents: null })
      .where(
        and(
          eq(offer.id, offerId),
          eq(offer.restaurantId, restaurantId),
          isNotNull(offer.redeemedAt)
        )
      )
      .returning({ id: offer.id });
    return row ? { ok: true } : { ok: false, reason: 'not-redeemed' };
  } catch (e) {
    if (uniqueViolationConstraint(e) !== null) return { ok: false, reason: 'slot-taken' };
    throw e;
  }
}

export type CheckResult = { ok: true } | { ok: false; reason: 'not-redeemed' };

/**
 * Sets or clears the check amount on a redeemed offer.
 *
 * This is the correction the redeem page defers to. There, the first write
 * wins — guarded on the column being null — so that repeated staff submissions
 * cannot overwrite a recorded figure. Here there is deliberately no such guard:
 * fixing a typo is the whole point.
 *
 * Still guarded on the offer being redeemed, so the column can never carry an
 * amount for an offer nobody used — see `undoRedemption` for who reads it.
 */
export async function overrideCheckAmount(
  restaurantId: string,
  offerId: string,
  cents: number | null
): Promise<CheckResult> {
  const [row] = await db
    .update(offer)
    .set({ checkAmountCents: cents })
    .where(
      and(eq(offer.id, offerId), eq(offer.restaurantId, restaurantId), isNotNull(offer.redeemedAt))
    )
    .returning({ id: offer.id });
  return row ? { ok: true } : { ok: false, reason: 'not-redeemed' };
}

export type ExtendResult =
  | { ok: true; expiresAt: Date }
  | { ok: false; reason: 'not-found' | 'redeemed' | 'not-later' };

/**
 * Pushes an offer's expiry out, counted from today.
 *
 * Undoing a redemption on its own is not enough to make an expired offer usable
 * again — the redeem action requires `expires_at > now()` — so the admin needs
 * a way to give the guest their code back. It is deliberately a separate,
 * explicit control rather than something the undo does quietly: changing when
 * an offer dies is a decision, and an undo that silently moved the date would
 * be one nobody chose.
 *
 * Uses `offerExpiresAt` rather than adding milliseconds, so the new date lands
 * at end-of-day in the restaurant's zone like every other expiry in the system
 * and the guest's own page shows a coherent one.
 */
/**
 * The rows an extension may write: this offer, at this restaurant, still
 * unredeemed.
 *
 * Exported so the test that covers the race can assert against the *same*
 * predicate rather than a hand-copied likeness of it — a duplicate would go on
 * passing after this one changed, which is the opposite of what that test is
 * for.
 */
export function extendableOffer(restaurantId: string, offerId: string) {
  return and(
    eq(offer.id, offerId),
    eq(offer.restaurantId, restaurantId),
    isNull(offer.redeemedAt)
  );
}

export async function extendExpiry(
  restaurantId: string,
  offerId: string,
  days: number,
  timezone: string,
  now: Date = new Date()
): Promise<ExtendResult> {
  const [row] = await db
    .select({ expiresAt: offer.expiresAt, redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(and(eq(offer.id, offerId), eq(offer.restaurantId, restaurantId)))
    .limit(1);
  if (!row) return { ok: false, reason: 'not-found' };
  if (row.redeemedAt) return { ok: false, reason: 'redeemed' };

  const expiresAt = offerExpiresAt(now, days, timezone);
  // Never shorten by accident: an offer with a month left would otherwise lose
  // three weeks to someone picking the default.
  if (expiresAt <= row.expiresAt) return { ok: false, reason: 'not-later' };

  // Checked, not assumed: the read above and this write are two round trips,
  // and staff redeeming at the counter in between would leave the guard
  // matching nothing. Reporting success for an expiry that was never written
  // is worse than reporting the collision — the admin would walk away
  // believing the guest has their code back.
  const [updated] = await db
    .update(offer)
    .set({ expiresAt })
    .where(extendableOffer(restaurantId, offerId))
    .returning({ id: offer.id });
  if (!updated) return { ok: false, reason: 'redeemed' };
  return { ok: true, expiresAt };
}

/**
 * The `Expires` cell. Every issuer writes end-of-local-day expiries, but the
 * cancel sweep retires a stopped broadcast's undelivered offers at the sweep
 * instant (decisions.md §20) — for those, a bare date would assert a day of
 * validity the guest never had, so the cell keeps the time of death.
 */
function csvExpiry(expiresAt: Date, timezone: string): string {
  const date = csvLocalDate(expiresAt, timezone);
  const endOfDay = endOfDayInZone(date, timezone);
  return endOfDay?.getTime() === expiresAt.getTime()
    ? date
    : csvLocalDateTime(expiresAt, timezone);
}

/**
 * Every offer this restaurant has issued, for the CSV. Never the token.
 *
 * Dates are rendered in the restaurant's zone, like every other offer date an
 * admin or guest sees. `Expires` is date-only where that is what it is — every
 * issuer stores the last moment of a local day, whose UTC rendering would
 * show the day *after* the one the owner picked, making an offer redeemed on
 * its last evening look honored after expiry; the one early-retirement
 * exception keeps its time (`csvExpiry` above). `Issued` and
 * `Redeemed` are real instants but print as local wall-clock time so they
 * compare coherently against that date; a UTC timestamp in the next column
 * would reintroduce the same off-by-a-day.
 */
export async function offerCsvRows(restaurantId: string, timezone: string): Promise<string[][]> {
  const rows = await db
    .select({
      code: offer.code,
      description: offer.description,
      firstName: customer.firstName,
      email: customer.email,
      campaignName: campaign.name,
      issuedAt: offer.issuedAt,
      expiresAt: offer.expiresAt,
      redeemedAt: offer.redeemedAt,
      checkAmountCents: offer.checkAmountCents
    })
    .from(offer)
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .innerJoin(campaign, eq(offer.campaignId, campaign.id))
    .where(eq(offer.restaurantId, restaurantId))
    .orderBy(desc(offer.issuedAt));

  return [
    [
      'Code',
      'Offer',
      'Campaign',
      'Guest',
      'Email',
      'Issued',
      'Expires',
      'Redeemed',
      'Check amount'
    ],
    ...rows.map((r) => [
      r.code,
      r.description,
      r.campaignName,
      r.firstName,
      r.email,
      csvLocalDateTime(r.issuedAt, timezone),
      csvExpiry(r.expiresAt, timezone),
      csvLocalDateTime(r.redeemedAt, timezone),
      // Dollars with two decimals, unquoted of currency so a spreadsheet can
      // sum the column.
      r.checkAmountCents === null ? '' : (r.checkAmountCents / 100).toFixed(2)
    ])
  ];
}

/** Headline numbers for the offers page, matching the owner dashboard's shape. */
export async function offerTotals(restaurantId: string) {
  const [row] = await db
    .select({
      issued: count(),
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)`,
      recordedCents: sql<number>`coalesce(sum(${offer.checkAmountCents}), 0)`
    })
    .from(offer)
    .where(eq(offer.restaurantId, restaurantId));
  return {
    issued: Number(row?.issued ?? 0),
    redeemed: Number(row?.redeemed ?? 0),
    recordedCents: Number(row?.recordedCents ?? 0)
  };
}
