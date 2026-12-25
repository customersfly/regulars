import { and, eq, isNotNull, max } from 'drizzle-orm';
import { STAGE_TIMING } from '#lib/stages.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, reviewCountEntry } from '#lib/server/db/schema.js';
import { canRequestReview, restaurantAutomates } from '#lib/server/eligibility.js';
import { errorCode } from '#lib/server/error-code.js';
import { isPlacesConfigured, placeReviewStats } from '#lib/server/places.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { todayInZone } from '#lib/server/time.js';

/**
 * Google reviews: who may be asked for one, and the daily review-count snapshot the dashboard
 * charts. Readings are append-only: the first is the baseline, so a failed reading writes
 * nothing rather than a zero.
 */

export { canRequestReview };

/** The review request's window after a guest first uses their welcome gift. */
export const REVIEW_WINDOW = STAGE_TIMING['review-request'];

// Every reading is a metered call; a ceiling for the runaway where each run re-reads everyone.
const DAILY_READINGS = 1000;

/**
 * Takes one reading per restaurant with a Google place id that has none yet on its own
 * calendar day. Nothing without a Places key; the demo and paused restaurants are skipped.
 * Never throws for one restaurant: a bad place id must not cost the others their reading.
 */
export async function snapshotReviewCounts(now: Date): Promise<Record<string, number>> {
  const counts = { due: 0, written: 0, missing: 0, errors: 0, unconfigured: 0 };
  if (!isPlacesConfigured()) {
    counts.unconfigured = 1;
    return counts;
  }
  const rows = await db()
    .select({
      id: restaurant.id,
      placeId: restaurant.googlePlaceId,
      timezone: restaurant.timezone,
      last: max(reviewCountEntry.createdAt),
    })
    .from(restaurant)
    .leftJoin(reviewCountEntry, eq(reviewCountEntry.restaurantId, restaurant.id))
    .where(and(isNotNull(restaurant.googlePlaceId), restaurantAutomates()))
    .groupBy(restaurant.id);
  // Compared in JS: `todayInZone` reads an unusable zone as UTC where SQL would throw.
  const due = rows.filter(
    (r) => !r.last || todayInZone(r.last, r.timezone).date !== todayInZone(now, r.timezone).date,
  );
  counts.due = due.length;

  for (const r of due) {
    if (!(await consumeRateLimit('places:readings', DAILY_READINGS, 86_400))) break;
    try {
      const stats = await placeReviewStats(r.placeId!);
      if (stats.userRatingCount === null) {
        counts.missing += 1;
        continue;
      }
      await db().insert(reviewCountEntry).values({
        restaurantId: r.id,
        count: stats.userRatingCount,
        rating: stats.rating,
        createdAt: now,
      });
      counts.written += 1;
    } catch (e) {
      counts.errors += 1;
      console.error(`reviews: the reading for ${r.id} failed: ${errorCode(e)}`);
    }
  }
  return counts;
}
