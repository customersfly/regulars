/**
 * Shared plumbing for the jobs the cron endpoint runs.
 *
 * There are two of them now — the message sequence and the review-count refresh
 * — and they had independently grown the same per-item error isolation. One
 * copy so a change to how a failed item is counted or logged happens once.
 */

/** Anything a batch job counts failures on. */
export interface ErrorCounter {
  errors: number;
}

/**
 * Runs one item's work, keeping a failure to that item.
 *
 * A transient error on one guest is no reason to abandon the rest of the batch,
 * the stages after it, or the demo purge that runs last. The item is left for
 * the next run to pick up, and the caller sees `undefined` rather than an
 * exception.
 *
 * `label` prefixes the log line and should name the job and the item, e.g.
 * `sequence: row` or `reviews: ${restaurantId}`.
 */
export async function attempt<T>(
  summary: ErrorCounter,
  label: string,
  run: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await run();
  } catch (e) {
    summary.errors++;
    console.error(`${label} failed: ${e instanceof Error ? e.message : e}`);
    return undefined;
  }
}
