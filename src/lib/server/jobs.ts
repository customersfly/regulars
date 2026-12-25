import { error } from '@sveltejs/kit';
import { JOBS_SECRET, ORIGIN } from '$app/env/private';
import { asc, sql } from 'drizzle-orm';
import { runBirthdays } from '#lib/server/birthdays.js';
import { startDueBroadcasts } from '#lib/server/broadcasts.js';
import { db } from '#lib/server/db/index.js';
import { jobRun } from '#lib/server/db/schema.js';
import { sendBudget, sweepStaleClaims } from '#lib/server/delivery.js';
import { purgeDemo } from '#lib/server/demo.js';
import { errorCode } from '#lib/server/error-code.js';
import { queueBound } from '#lib/server/queue.js';
import { sweepRateLimits } from '#lib/server/rate-limit.js';
import { snapshotReviewCounts } from '#lib/server/reviews.js';
import { runFollowUps } from '#lib/server/sequence.js';

/**
 * The scheduled work. The jobs Worker (`workers/jobs`) calls `/api/jobs/hourly` and, for each
 * queued campaign batch, `/api/jobs/send-batch`, with the bearer `JOBS_SECRET`. Each job runs
 * through `runJob`, which writes its one `job_run` row; nothing alerts when a job goes quiet,
 * the row on `/admin/jobs` is the record.
 */

export type JobCounts = Record<string, number>;

/** Every job the panel lists, in the order the hourly run takes them. */
export const JOBS = {
  'stale-claims': 'Settles sends whose provider never answered, for a person to look at.',
  'scheduled-campaigns': 'Starts campaigns whose time has come and restarts stalled ones.',
  birthdays: 'Sends birthday offers from 9am in each restaurant’s time zone.',
  'follow-ups': 'Referral rewards and invites, review requests and reminders.',
  'review-counts': 'Reads each restaurant’s Google review count once a day.',
  'demo-purge': 'Deletes demo guests a week after they joined.',
  'rate-limits': 'Clears rate-limit windows that have run out.',
  'send-batch': 'One batch of a campaign, delivered by the queue.',
} as const;

export type JobName = keyof typeof JOBS;

/**
 * The hourly run's clock: well inside the 15 minutes a cron invocation may wait on the app,
 * so the request ends before the platform cuts it.
 */
export const HOURLY_BUDGET_MS = 5 * 60_000;

export interface JobOutcome {
  ok: boolean;
  counts: JobCounts | null;
  error: string | null;
  ms: number;
}

/**
 * Runs one job and records its start, finish, counts and any error. Never throws: one job's
 * failure must not stop the next, and a row that cannot be written is only logged.
 */
export async function runJob(name: JobName, work: () => Promise<JobCounts>): Promise<JobOutcome> {
  const started = Date.now();
  await record(name, { lastStartedAt: new Date(started), lastFinishedAt: null });
  try {
    const counts = await work();
    const finished = new Date();
    await record(name, {
      lastFinishedAt: finished,
      lastSucceededAt: finished,
      lastError: null,
      lastCounts: counts,
    });
    return { ok: true, counts, error: null, ms: finished.getTime() - started };
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    console.error(`jobs: ${name} failed: ${errorCode(e)}`);
    await record(name, { lastFinishedAt: new Date(), lastError: message, lastCounts: null });
    return { ok: false, counts: null, error: message, ms: Date.now() - started };
  }
}

async function record(job: JobName, values: Partial<typeof jobRun.$inferInsert>): Promise<void> {
  try {
    await db()
      .insert(jobRun)
      .values({ job, ...values })
      .onConflictDoUpdate({ target: jobRun.job, set: values });
  } catch (e) {
    console.error(`jobs: could not record ${job}: ${errorCode(e)}`);
  }
}

/**
 * The hourly run, in order, under one deadline and one budget of provider calls. Inline
 * campaign batches (no queue bound) get half of what is left of each, so a large list cannot
 * crowd out birthdays and follow-ups.
 */
export async function runHourly({
  now = new Date(),
  origin,
  budgetMs = HOURLY_BUDGET_MS,
}: {
  now?: Date;
  origin: string;
  budgetMs?: number;
}): Promise<Record<string, JobOutcome>> {
  const deadline = Date.now() + budgetMs;
  const half = () => Date.now() + (deadline - Date.now()) / 2;
  const budget = sendBudget();
  const campaignBudget = { left: Math.floor(budget.left / 2) };
  budget.left -= campaignBudget.left;
  return {
    'stale-claims': await runJob('stale-claims', async () => ({
      swept: await sweepStaleClaims(),
    })),
    'scheduled-campaigns': await runJob('scheduled-campaigns', async () => {
      const counts = await startDueBroadcasts({
        now,
        origin,
        deadline: half(),
        budget: campaignBudget,
      });
      budget.left += campaignBudget.left;
      return counts;
    }),
    birthdays: await runJob('birthdays', () => runBirthdays({ now, origin, deadline, budget })),
    'follow-ups': await runJob('follow-ups', () => runFollowUps({ now, origin, deadline, budget })),
    'review-counts': await runJob('review-counts', () => snapshotReviewCounts(now)),
    'demo-purge': await runJob('demo-purge', () => purgeDemo(now)),
    'rate-limits': await runJob('rate-limits', async () => ({
      cleared: await sweepRateLimits(now),
    })),
  };
}

/**
 * Lets a jobs request through or throws: 404 while `JOBS_SECRET` is unset (the endpoint does
 * not exist on a deployment that has not set up jobs), 401 for a wrong or missing bearer.
 */
export async function authorizeJobRequest(request: Request): Promise<void> {
  if (!JOBS_SECRET) error(404, 'Not found');
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!provided || !(await sameSecret(provided, JOBS_SECRET))) error(401, 'Not authorized');
}

/**
 * Compares two secrets without an early exit: both are hashed first, so the comparison always
 * runs over 32 bytes and leaks neither content nor length through its timing.
 */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [x, y] = await Promise.all(
    [a, b].map(
      async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s))),
    ),
  );
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export const MISSING_ORIGIN =
  'ORIGIN is not set, so messages would link to the jobs Worker’s placeholder host. Set ORIGIN to this site’s public address.';

/**
 * The origin links in a job request's messages point at: `ORIGIN`, never the request's own.
 * The jobs Worker reaches `/api/jobs/*` through a service binding on a placeholder host, so a
 * job request's URL is not a public address. Without `ORIGIN` the request fails before
 * anything is sent, recorded against `jobs` for /admin/jobs. A page that runs a job by hand
 * passes its own origin instead, which is real.
 */
export async function jobOrigin(jobs: JobName[]): Promise<string> {
  if (ORIGIN) return ORIGIN;
  for (const job of jobs) {
    await runJob(job, async () => {
      throw new Error(MISSING_ORIGIN);
    });
  }
  error(500, MISSING_ORIGIN);
}

export interface JobPanelRow {
  job: JobName;
  description: string;
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  lastSucceededAt: Date | null;
  lastError: string | null;
  lastCounts: JobCounts | null;
  /** How long the last run took; null while it runs or before it ever has. */
  ms: number | null;
}

/** Every job with its last run, and whether the schedule can reach this deployment at all. */
export async function jobsPanel(): Promise<{
  jobs: JobPanelRow[];
  secretConfigured: boolean;
  queueBound: boolean;
}> {
  const rows = await db()
    .select({
      job: jobRun.job,
      lastStartedAt: jobRun.lastStartedAt,
      lastFinishedAt: jobRun.lastFinishedAt,
      lastSucceededAt: jobRun.lastSucceededAt,
      lastError: jobRun.lastError,
      lastCounts: jobRun.lastCounts,
      ms: sql<
        number | null
      >`(extract(epoch from (${jobRun.lastFinishedAt} - ${jobRun.lastStartedAt})) * 1000)::int`,
    })
    .from(jobRun)
    .orderBy(asc(jobRun.job));
  const byJob = new Map(rows.map((row) => [row.job, row]));
  // Driven by JOBS, not the table: a job that never ran has no row and still belongs here.
  const jobs = (Object.keys(JOBS) as JobName[]).map((job) => {
    const row = byJob.get(job);
    return {
      job,
      description: JOBS[job],
      lastStartedAt: row?.lastStartedAt ?? null,
      lastFinishedAt: row?.lastFinishedAt ?? null,
      lastSucceededAt: row?.lastSucceededAt ?? null,
      lastError: row?.lastError ?? null,
      lastCounts: row?.lastCounts ?? null,
      ms: row?.lastFinishedAt ? row.ms : null,
    };
  });
  return { jobs, secretConfigured: Boolean(JOBS_SECRET), queueBound: queueBound() };
}
