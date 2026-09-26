import { and, eq, ne, sql } from 'drizzle-orm';
import { db } from './db';
import { campaignRun } from './db/schema';

/**
 * Today's run for a daily automation: creates it, or resumes one this day
 * already started and did not finish. Returns null only when the day is done,
 * so a tick cut off mid-send is resumed rather than abandoned; the per-guest
 * message claim is what prevents a duplicate. Not an option on the broadcast's
 * `ensureRun`, which would happily restart a finished day.
 */
export async function claimDailyRun(
  campaignId: string,
  runKey: string,
  plannedRecipients: () => Promise<number>
): Promise<string | null> {
  const today = () =>
    db
      .select({ id: campaignRun.id, status: campaignRun.status })
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.runKey, runKey)))
      .limit(1);

  // The common case, looked up first so `plannedRecipients` is never paid for a declined run.
  const [already] = await today();
  if (already) return already.status === 'running' ? already.id : null;

  // A previous day left running would collide on `campaign_run_live_uq`, a different
  // index from the one the insert below infers, and throw rather than defer.
  await db
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(
      and(
        eq(campaignRun.campaignId, campaignId),
        eq(campaignRun.status, 'running'),
        ne(campaignRun.runKey, runKey)
      )
    );

  const [created] = await db
    .insert(campaignRun)
    .values({ campaignId, status: 'running', plannedRecipients: await plannedRecipients(), runKey })
    .onConflictDoNothing({
      target: [campaignRun.campaignId, campaignRun.runKey],
      where: sql`run_key is not null`
    })
    .returning({ id: campaignRun.id });
  if (created) return created.id;

  // Another tick created today between the lookup and the insert.
  const [winner] = await today();
  return winner?.status === 'running' ? winner.id : null;
}
