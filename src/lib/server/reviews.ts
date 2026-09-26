import { and, asc, eq, gt, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import { db } from './db';
import { restaurant, reviewCountEntry } from './db/schema';
import { isPlacesConfigured, placeReviewStats } from './places';
import { consumeRateLimit } from './rate-limit';

/**
 * Google review counts, refreshed from the stored place ID. Readings are
 * append-only: the first is the baseline, the latest the current count, so a
 * failed reading writes nothing rather than a zero.
 */

/** Restaurants per run. Well above the client count; a ceiling, not a target. */
const BATCH = 25;

// Twenty rather than twenty-four: at exactly 24 an hourly cron slips a
// restaurant an hour a day and it drifts through the schedule.
const MIN_HOURS = 20;

// A daily ceiling separate from the admin-facing `places:` budget, guarding
// the runaway where a failing insert leaves every restaurant perpetually due.
// Only binding once `BATCH` × 24 exceeds it.
const DAILY_CALLS = 1000;

export interface ReviewRefreshSummary {
  /** Restaurants due a reading this run. */
  due: number;
  /** Readings written. */
  written: number;
  /** Google answered without a count: the listing may have moved or gone. */
  missing: number;
  /** Restaurants abandoned because something threw. The run continues. */
  errors: number;
  /** No Places key, or the daily budget is spent. */
  skipped: boolean;
}

const empty = (): ReviewRefreshSummary => ({
  due: 0,
  written: 0,
  missing: 0,
  errors: 0,
  skipped: false
});

/**
 * Restaurants whose last reading is old enough to take another. Paused
 * restaurants are excluded: every reading is a metered API call.
 */
function dueForRefresh() {
  return db
    .select({ id: restaurant.id, placeId: restaurant.googlePlaceId })
    .from(restaurant)
    .where(
      and(
        eq(restaurant.isDemo, false),
        isNull(restaurant.pausedAt),
        isNotNull(restaurant.googlePlaceId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(reviewCountEntry)
            .where(
              and(
                eq(reviewCountEntry.restaurantId, restaurant.id),
                gt(reviewCountEntry.createdAt, sql`now() - make_interval(hours => ${MIN_HOURS})`)
              )
            )
        )
      )
    )
    .orderBy(asc(restaurant.createdAt))
    .limit(BATCH);
}

/**
 * Takes one reading per due restaurant. Never throws: it runs after the sends,
 * and a review count is not worth failing a run that has delivered mail.
 */
export async function refreshReviewCounts(): Promise<ReviewRefreshSummary> {
  const summary = empty();

  // Not an error: an absent Places key just means no reading today.
  if (!isPlacesConfigured()) {
    summary.skipped = true;
    return summary;
  }

  try {
    const rows = await dueForRefresh();
    summary.due = rows.length;

    for (const row of rows) {
      if (!row.placeId) continue;
      try {
        if (!(await consumeRateLimit('places:refresh:global', DAILY_CALLS, 86_400))) {
          summary.skipped = true;
          break;
        }
        const stats = await placeReviewStats(row.placeId);
        if (stats.userRatingCount === null) {
          summary.missing++;
          continue;
        }
        await db.insert(reviewCountEntry).values({
          restaurantId: row.id,
          count: stats.userRatingCount,
          rating: stats.rating,
          source: 'places'
        });
        summary.written++;
      } catch (e) {
        // One restaurant's bad place ID must not cost the others their reading.
        summary.errors++;
        console.error(`reviews: ${row.id} failed: ${e instanceof Error ? e.message : e}`);
      }
    }
  } catch (e) {
    console.error(`reviews: refresh failed: ${e instanceof Error ? e.message : e}`);
  }

  return summary;
}
