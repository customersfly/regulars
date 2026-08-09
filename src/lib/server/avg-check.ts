import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { offer } from './db/schema';
import type { AvgCheck } from '$lib/dashboard/stats';

/**
 * What to value a redemption at when nobody typed a check amount in.
 *
 * Revenue on the dashboard is recorded checks plus every *other* redemption at
 * the restaurant's average check (functional spec §6), and that average is an
 * ordinary field an admin fills in at provisioning. Left at 0 — which it is by
 * default, and stays for any restaurant nobody thought to ask — the estimate
 * collapses to the recorded half. That is not "no revenue to report", it is
 * "revenue we declined to count", and the tile read as the former: a restaurant
 * whose staff record one check in five was shown a fifth of its own takings.
 *
 * So an unset average falls back to the restaurant's *own* recorded checks. Not
 * a house number and not a sector average: the checks this restaurant has
 * actually rung up are the best evidence for the ones it did not record, they
 * cost one query, and they improve on their own as staff record more.
 *
 * A configured average always wins. It is the owner's own figure, it covers
 * every cover rather than the self-selected ones staff bothered to type in, and
 * an estimate that silently disagreed with the number on their setup form would
 * be the harder of the two to explain.
 */

/**
 * Below this many recorded checks there is no average worth having.
 *
 * One $9 dessert check applied to two hundred unrecorded redemptions is not an
 * estimate, it is a rumour with a currency symbol — and the figure would swing
 * by multiples as the next check came in, moving a headline number for reasons
 * the owner cannot see. Three is not a statistical threshold; it is the point
 * at which one outlier stops being the entire answer. Under it we report the
 * recorded half and say on the page that that is all it is.
 */
export const MIN_DERIVED_CHECKS = 3;

/**
 * The average check to value unrecorded redemptions at, with its provenance.
 *
 * Costs nothing for the common case: a configured average returns without
 * touching the database, so only restaurants that have none pay for the query.
 *
 * The sample is **restaurant-wide**, while the figures it feeds are scoped to
 * one campaign. That asymmetry is deliberate — the average check is a fact
 * about the restaurant, not about a campaign, so every check on file is
 * evidence for it. Scoping the sample the way the totals are scoped would let a
 * restaurant whose recorded checks came mostly from broadcasts fall under the
 * threshold with hundreds of them in the table.
 *
 * No `redeemed_at` filter, matching every other reader of this column: an
 * amount cannot exist without a redemption, because the redeem page requires
 * one, the admin override requires one, and undoing a redemption clears the
 * amount with it.
 */
export async function effectiveAvgCheck(rest: {
  id: string;
  avgCheckCents: number;
}): Promise<AvgCheck> {
  if (rest.avgCheckCents > 0) {
    return { cents: rest.avgCheckCents, source: 'configured', sampleSize: 0 };
  }

  const [row] = await db
    .select({
      // Rounded in SQL: `avg` over an integer column returns numeric, which the
      // driver hands back as a string, and `round()` here keeps the conversion
      // on one side of the wire instead of parsing a decimal in JS.
      cents: sql<number>`coalesce(round(avg(${offer.checkAmountCents})), 0)::int`,
      checks: sql<number>`count(*)::int`
    })
    .from(offer)
    .where(and(eq(offer.restaurantId, rest.id), isNotNull(offer.checkAmountCents)));

  const sampleSize = row?.checks ?? 0;
  const cents = row?.cents ?? 0;

  // `cents <= 0` cannot happen through the app — `parseCheckAmountCents` rejects
  // zero and negatives — but a zero average would report an estimate identical
  // to the recorded total while claiming to have estimated something.
  if (sampleSize < MIN_DERIVED_CHECKS || cents <= 0) {
    return { cents: 0, source: 'none', sampleSize };
  }
  return { cents, source: 'recorded', sampleSize };
}
