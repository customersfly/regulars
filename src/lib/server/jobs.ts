import { error } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { CRON_SECRET } from '$app/env/private';
import { SITE_URL } from '#lib/constants.js';
import { db } from './db';
import { jobRun } from './db/schema';
import { platformNotifyRecipients } from './email/recipients';
import { isEmailConfigured, sendEmail } from './email/resend';
import { agedOutEmail, type AgedOutData } from './email/templates/aged-out';
import { jobHealthEmail } from './email/templates/job-health';
import { consumeRateLimit } from './rate-limit';
import { secretMatches } from './secrets';
import { formatAge } from './time';
import { logError } from './log';

/**
 * The scheduled jobs: the wrapper every cron endpoint runs in, and the
 * dead-man's switch that notices when one stops. A run that never happens
 * leaves no row, so only the absence of a success detects it. Each job checks
 * another (`WATCHES`), since a job cannot notice its own silence; the admin
 * dashboard catches every job being down together. See docs/decisions.md, "A
 * job proves it is alive".
 */

export type JobName = 'sequence' | 'broadcast-drain' | 'birthdays';

interface JobConfig {
  label: string;
  /** No success within this many seconds means something is wrong. */
  staleAfterSeconds: number;
  /** Minimum gap between two alerts about the same outage. */
  cooldownSeconds: number;
  /** What stops working while it is down, quoted into the alert. */
  consequence: string;
}

/** Thresholds and cooldowns per job. Cloudflare promises cron triggers eventually, not punctually. */
export const JOBS: Record<JobName, JobConfig> = {
  sequence: {
    label: 'the hourly message sequence',
    staleAfterSeconds: 150 * 60,
    cooldownSeconds: 6 * 60 * 60,
    consequence:
      'Reminders, review requests, referral invites and referral rewards are not going out.'
  },
  birthdays: {
    label: 'the birthday automation',
    // Not 150: the watcher (the sequence, at :07) only ever observes this heartbeat
    // (at :37) at 30, 90, 150... minutes, so 120 sits clear of the grid.
    staleAfterSeconds: 120 * 60,
    // Tighter than the sequence's: during an outage a fresh block of timezones
    // loses its day every few hours, irrecoverably until next year.
    cooldownSeconds: 4 * 60 * 60,
    consequence:
      'Birthday offers are not going out, and a birthday missed today is missed until next year.'
  },
  'broadcast-drain': {
    label: 'the broadcast drain',
    staleAfterSeconds: 15 * 60,
    cooldownSeconds: 3 * 60 * 60,
    consequence: 'Any broadcast in progress has stalled part-way through its list.'
  }
};

/**
 * Who watches whom: a ring, so every job is watched by exactly one other and
 * none by itself. `Record<JobName, JobName>` means a fourth job cannot be added
 * without saying where it goes.
 */
export const WATCHES: Record<JobName, JobName> = {
  'broadcast-drain': 'sequence',
  sequence: 'birthdays',
  birthdays: 'broadcast-drain'
};

/** Reads a `Bearer <token>` Authorization header, or undefined if absent. */
function bearerToken(request: Request): string | undefined {
  const [scheme, ...rest] = (request.headers.get('authorization') ?? '').split(' ');
  if (scheme.toLowerCase() !== 'bearer') return undefined;
  return rest.join(' ').trim() || undefined;
}

/**
 * One scheduled job's request from the `customersfly-cron` Worker (the adapter
 * regenerates the app's Worker entry, so there is no `scheduled` export here).
 * Guarded by a bearer key alone: the CSRF check covers only form content
 * types. `work` gets the public origin its links must point at and returns
 * the run summary, which is logged and answered.
 */
export async function runCronJob(
  job: JobName,
  { request, url }: { request: Request; url: URL },
  work: (origin: string) => Promise<object>
): Promise<Response> {
  if (!CRON_SECRET) {
    // Unconfigured rather than unauthorized, so the cron logs say which it is.
    error(503, 'The scheduled sender is not configured.');
  }
  if (!secretMatches(bearerToken(request), CRON_SECRET)) {
    error(401, 'Not authorized.');
  }
  // Before anything is claimed: a claim without a working provider settles
  // `failed`, and a failed row is never retried automatically.
  if (!isEmailConfigured()) {
    error(503, 'Email is not configured.');
  }

  const started = Date.now();
  const result = await work(url.origin);

  // The heartbeat and this job's turn in the ring. Both non-throwing, and
  // recorded only after the work and past the guards, so a deployment that
  // cannot send never looks alive.
  await Promise.all([recordJobSuccess(job, url.origin), checkJobHealth(WATCHES[job], url.origin)]);

  const summary = { ok: true as const, ms: Date.now() - started, ...result };
  console.log(`cron: ${JSON.stringify(summary)}`);
  return Response.json(summary);
}

export type JobStatus = 'ok' | 'stale' | 'never';

export interface JobHealthRow {
  job: JobName;
  label: string;
  status: JobStatus;
  /** "14 minutes ago", or null when it has never run. */
  ageLabel: string | null;
}

/**
 * Who to mail, or null if nobody should be mailed from this deployment. The
 * origin gate is what stops a preview (no cron, stale `job_run`) mailing an outage.
 */
function alertRecipients(origin: string): string[] | null {
  if (origin !== SITE_URL || !isEmailConfigured()) return null;
  const recipients = platformNotifyRecipients();
  return recipients.length > 0 ? recipients : null;
}

/** Mails an outage or its end. Logs a failed send rather than throwing. */
async function mailJobHealth(
  kind: 'down' | 'recovered',
  job: JobName,
  lastSuccessAt: Date,
  recipients: string[]
): Promise<void> {
  const { label, consequence } = JOBS[job];
  const ageSeconds = Math.max(0, Math.round((Date.now() - lastSuccessAt.getTime()) / 1000));
  const sent = await sendEmail(
    recipients,
    jobHealthEmail({ kind, label, lastSuccessAt, ageSeconds, consequence })
  );
  if (!sent.ok) {
    const what = kind === 'down' ? 'outage' : 'recovery';
    logError(`jobs: ${what} mail for ${job} failed`, sent.error);
  }
}

/**
 * Marks a job alive, and reports the outage it just ended. One statement, since
 * neon-http has no transactions: the `CASE` reads the locked row, so of two
 * concurrent successes only one gets `recovered_from` and mails. A CTE snapshot
 * would not: under READ COMMITTED both callers would see the alert still open.
 */
export async function recordJobSuccess(job: JobName, origin: string): Promise<void> {
  try {
    const result = await db.execute<{ recovered_from: string | null }>(sql`
      INSERT INTO job_run ("job", "last_success_at") VALUES (${job}, now())
      ON CONFLICT ("job") DO UPDATE SET
        "last_success_at" = now(),
        "recovered_from" = CASE
          WHEN job_run."alerted_at" IS NOT NULL THEN job_run."last_success_at" END,
        "alerted_at" = NULL
      RETURNING "recovered_from"
    `);

    const recoveredFrom = result.rows[0]?.recovered_from;
    if (!recoveredFrom) return; // healthy already, or the very first run

    const recipients = alertRecipients(origin);
    if (!recipients) return;

    await mailJobHealth('recovered', job, new Date(recoveredFrom), recipients);
  } catch (e) {
    // Never throws: losing a heartbeat must not turn a successful run into a 500.
    logError(`jobs: recording ${job} failed`, e);
  }
}

/**
 * Alerts if `job` has gone quiet, at most once per cooldown. The UPDATE claims
 * the right to alert before sending, so two concurrent checks mail once; a job
 * with no row matches nothing. A failed send keeps the claim, so the cooldown
 * doubles as the retry interval rather than a per-minute mail storm.
 */
export async function checkJobHealth(job: JobName, origin: string): Promise<void> {
  try {
    // Gate before the claim, so a preview cannot burn production's cooldown.
    const recipients = alertRecipients(origin);
    if (!recipients) return;

    const { staleAfterSeconds, cooldownSeconds } = JOBS[job];
    const claimed = await db.execute<{ last_success_at: string }>(sql`
      UPDATE job_run SET "alerted_at" = now()
      WHERE "job" = ${job}
        AND "last_success_at" < now() - make_interval(secs => ${staleAfterSeconds})
        AND ("alerted_at" IS NULL OR "alerted_at" < now() - make_interval(secs => ${cooldownSeconds}))
      RETURNING "last_success_at"
    `);

    const row = claimed.rows[0];
    if (!row) return; // fresh, missing, or already alerted inside the cooldown

    await mailJobHealth('down', job, new Date(row.last_success_at), recipients);
  } catch (e) {
    logError(`jobs: checking ${job} failed`, e);
  }
}

/** Every job's current state, for the admin dashboard. The age is the database's clock, not the app's. */
export async function jobHealth(): Promise<JobHealthRow[]> {
  const rows = await db
    .select({
      job: jobRun.job,
      ageSeconds: sql<number>`extract(epoch from (now() - ${jobRun.lastSuccessAt}))::int`
    })
    .from(jobRun);

  const byJob = new Map(rows.map((row) => [row.job, row]));

  // Driven by JOBS, not by the table: a job that has never run has no row and still has to appear.
  return (Object.keys(JOBS) as JobName[]).map((job) => {
    const row = byJob.get(job);
    if (!row) {
      return { job, label: JOBS[job].label, status: 'never', ageLabel: null };
    }
    return {
      job,
      label: JOBS[job].label,
      status: row.ageSeconds > JOBS[job].staleAfterSeconds ? 'stale' : 'ok',
      ageLabel: formatAge(row.ageSeconds)
    };
  });
}

/** A backlog drains over days, so the hourly job would otherwise mail hourly. */
const AGED_OUT_COOLDOWN_SECONDS = 6 * 60 * 60;

/**
 * Mails when guests reached the end of the sending window unsent. The origin
 * gate comes before the cooldown is spent, so a preview cannot burn the window.
 */
export async function alertAgedOut(counts: AgedOutData, origin: string): Promise<void> {
  try {
    if (counts.reminders + counts.reviewRequests + counts.referralInvites <= 0) return;

    const recipients = alertRecipients(origin);
    if (!recipients) return;

    if (!(await consumeRateLimit('sequence:aged-out-alert', 1, AGED_OUT_COOLDOWN_SECONDS))) return;

    const sent = await sendEmail(recipients, agedOutEmail(counts));
    if (!sent.ok) logError('jobs: age-out mail failed', sent.error);
  } catch (e) {
    // Never throws: an alert must not turn a run that already delivered mail into a 500.
    logError('jobs: could not raise the age-out alert', e);
  }
}
