import { and, asc, eq, gt, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import { db } from './db';
import { restaurant, reviewCountEntry } from './db/schema';
import { isPlacesConfigured, placeReviewStats } from './places';
import { consumeRateLimit } from './rate-limit';

/**
 * Google review counts, refreshed from the place ID provisioning already stored
 * (functional spec §6). Nobody types these in.
 *
 * Readings are append-only: the first entry for a restaurant is its baseline and
 * the latest is its current count, so net-new is one minus the other. That is
 * also why a failed reading writes nothing rather than a zero — a bogus row
 * would corrupt the baseline permanently.
 */

/** Restaurants per run. Well above the client count; a ceiling, not a target. */
const BATCH = 25;

/**
 * How stale a reading must be before a restaurant is due again.
 *
 * Twenty rather than twenty-four because the cron runs hourly: at exactly 24 a
 * restaurant refreshed at 09:07 would not be due at 09:07 the next day, so it
 * would slip an hour every day and drift through the schedule.
 */
const MIN_HOURS = 20;

/**
 * A hard ceiling on what this can ever spend in a day, separate from the
 * admin-facing `places:` budget so neither can starve the other.
 *
 * The runaway it guards against is specific: if the insert below started
 * failing, every restaurant would stay perpetually due and be called on every
 * hourly run.
 *
 * Headroom, not a brake, at the current settings: `BATCH` × 24 hourly runs is
 * 600 calls a day, so the job cannot reach this number and the runaway above
 * would burn 600/day rather than trip it. Raising `BATCH` past ~41 is what
 * makes this the binding limit again.
 */
const DAILY_CALLS = 1000;

export interface ReviewRefreshSummary {
  /** Restaurants due a reading this run. */
  due: number;
  /** Readings written. */
  written: number;
  /** Google answered without a count — the listing may have moved or gone. */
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
 * Restaurants whose last reading is old enough to take another.
 *
 * Derived from the readings themselves rather than a `lastRefreshedAt` column:
 * the entry table already records exactly when we last looked, and a second
 * place to write that down is a second place for it to disagree.
 *
 * Paused restaurants are excluded on purpose. Pausing means stop spending on
 * this client, and every reading is a metered API call.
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
 * Takes one reading per due restaurant. Never throws: this runs at the end of
 * the cron, after the sends, and a review count is not worth failing a run that
 * has already delivered mail.
 *
 * No pacing delay between calls — unlike the sends, Places has no rate problem
 * at this volume and the sequential awaits already space them out.
 */
export async function refreshReviewCounts(): Promise<ReviewRefreshSummary> {
  const summary = empty();

  // Deliberately not an error, unlike the email check that gates the sends.
  // That one is fatal because claiming a send with no provider poisons the
  // ledger; an absent Places key just means no reading today.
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
