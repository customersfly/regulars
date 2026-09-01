import { sql } from 'drizzle-orm';
import { SITE_URL } from '$lib/constants';
import { db } from './db';
import { jobRun } from './db/schema';
import { platformNotifyRecipients } from './email/recipients';
import { isEmailConfigured, sendEmail } from './email/resend';
import { agedOutEmail } from './email/templates/aged-out';
import { jobHealthEmail } from './email/templates/job-health';
import { consumeRateLimit } from './rate-limit';
import { formatAge } from './time';

/**
 * A dead-man's switch for the scheduled jobs.
 *
 * Everything else the system knows about failure is written by a run that
 * happened: a send that fails leaves a `failed` message row the admin can see
 * and retry. A run that never happens leaves nothing at all — no rows, no
 * errors — and guests simply stop hearing from the restaurant.
 *
 * The cron Worker cannot report this itself. Its `post()` swallows every error
 * into `console.error`, so the scheduled invocation always succeeds: Cloudflare
 * would show a healthy cron while every request came back 401 from a
 * `CRON_SECRET` that drifted between the two Workers. Only the *absence* of a
 * success detects that, which is what this table records.
 *
 * ## Who checks
 *
 * Each job checks *another*, because a job cannot notice its own silence —
 * whatever runs the check is exactly what has stopped. With three jobs that is
 * a ring rather than a pair; see `WATCHES`. The admin dashboard is the
 * remaining trigger, and the one that catches every job being down together.
 *
 * The topology is deliberately asymmetric: the per-minute drain notices a dead
 * sequence within a minute of the threshold, while an hourly job takes up to an
 * hour to notice its own charge. That is the right way round — the cheap
 * frequent job watches an expensive rare one — but it means the drain's
 * fifteen-minute threshold governs what the *dashboard* shows, not how fast the
 * mail arrives. Tuning it down will not make alerts faster.
 *
 * ## What this cannot catch
 *
 * Every trigger lives in the app, so this detects a dead scheduler, not a dead
 * app. If every job stops and nobody opens the dashboard, nothing is sent. And
 * because all three cron endpoints refuse to run at all when email is unconfigured,
 * that particular failure silences the alarm about itself — it degrades to a
 * line in the cron Worker's log. Closing those needs a monitor outside this
 * system; see docs/decisions.md, "A job proves it is alive by writing a row".
 */

export type JobName = 'sequence' | 'broadcast-drain' | 'birthdays';

interface JobConfig {
  label: string;
  /** No success within this many seconds means something is wrong. */
  staleAfterSeconds: number;
  /** Minimum gap between two alerts about the same outage. */
  cooldownSeconds: number;
  /** What stops working while it is down — quoted into the alert. */
  consequence: string;
}

/**
 * Both numbers for every job, in one readable place.
 *
 * The sequence tolerates two missed ticks plus slack. Cloudflare promises cron
 * triggers eventually rather than punctually, and the sequence's own windows
 * are a day wide for review requests and three for reminders, so a two-hour gap
 * costs a guest nothing while a tighter threshold would cry wolf on every
 * deploy.
 *
 * The drain records a success on every tick, empty or not, so per-minute
 * freshness is real. Fifteen minutes sits far above its ~29-second batch and
 * any deploy window, while capping how long a broadcast can stall unnoticed.
 *
 * The cooldowns yield four, five and eight mails across a day-long outage:
 * enough to nag, not enough to train anyone to filter them. The drain's is
 * tightest because it gates a send an owner may be watching in real time; the
 * birthday job's sits between the two for a different reason, written on it.
 */
export const JOBS: Record<JobName, JobConfig> = {
  sequence: {
    label: 'the hourly message sequence',
    staleAfterSeconds: 150 * 60,
    cooldownSeconds: 6 * 60 * 60,
    consequence: 'Reminders and review requests are not going out.'
  },
  birthdays: {
    label: 'the birthday automation',
    // Two hours, and *not* the sequence's 150 minutes, because this is the one
    // job whose watcher samples on a grid rather than continuously.
    //
    // Birthdays beat at :37; their watcher is the sequence, which runs at :07.
    // So the age of this heartbeat is only ever observed at 30, 90, 150, 210…
    // minutes — nothing in between is ever seen. At 150 the observation lands
    // exactly on a 150-minute threshold, and the claim uses a strict `<`, so
    // whether it fires comes down to which side's variable workload ran longer
    // that hour: the sequence reaches its check after up to a minute of sends
    // plus the review refresh, and this job wrote its row after up to a minute
    // of its own. Heads it alerts at 2½ hours, tails it waits for 3½ — and the
    // comment claiming "two missed ticks" would be wrong half the time.
    //
    // 120 sits midway between the 90 and 150 observations, so one missed tick
    // still never alerts and two always do, with half an hour of clearance on
    // either side and no dependence on how long anything took. The sequence
    // keeps 150 because the per-minute drain watches it — continuous sampling,
    // no grid, no boundary to land on.
    staleAfterSeconds: 120 * 60,
    // Tighter than the sequence's six hours, because of the timezone sweep.
    // Nine o'clock local rolls round the world continuously, so during an
    // outage a fresh block of restaurants loses its day every few hours, and
    // each loss is irrecoverable until next year — the year anti-join will not,
    // and should not, re-run a past date (§17). Four hours means at most one
    // such block passes between nags.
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

export type JobStatus = 'ok' | 'stale' | 'never';

export interface JobHealthRow {
  job: JobName;
  label: string;
  status: JobStatus;
  /** "14 minutes ago", or null when it has never run. */
  ageLabel: string | null;
}

/**
 * Who to mail, or `null` if nobody should be mailed from this deployment at
 * all — the single gate both send paths call, rather than each checking a
 * piece of it.
 *
 * Previews deploy the app alone, against their own database and with no cron
 * pointed at them — so their `job_run` is empty or stale by construction, and
 * without the origin check every pull request would mail an outage. A blank
 * `LEAD_NOTIFY_EMAIL` is a valid, silent configuration, not a misconfiguration
 * to warn about. Returning the recipients themselves, instead of a bare
 * boolean, means a caller can't check this and then separately re-derive the
 * list — there would again be two places to keep in sync.
 */
function alertRecipients(origin: string): string[] | null {
  if (origin !== SITE_URL || !isEmailConfigured()) return null;
  const recipients = platformNotifyRecipients();
  return recipients.length > 0 ? recipients : null;
}

/**
 * Who watches whom.
 *
 * A ring, because a pair does not generalise and three hardcoded strings at
 * three call sites is how one of them silently stops matching. Three properties
 * hold, and they are the whole design: every job is watched by exactly one
 * other; no job watches itself, since a job cannot notice its own silence; and
 * every job performs exactly one check, so a fourth costs one write rather than
 * N. `Record<JobName, JobName>` means a fourth job cannot be added without
 * saying where in the ring it goes.
 *
 * The assignment is not arbitrary. The per-minute drain keeps the sequence, so
 * the cheap frequent job goes on noticing an expensive rare one within a minute
 * of the threshold (§14). The sequence hands its old charge — the drain — to
 * the birthday job, so the drain is still noticed within the hour, exactly as
 * before: nothing got slower, the watch simply moved. And the birthday job,
 * whose lateness is the one that costs a guest something irrecoverable, is
 * watched by the sequence.
 *
 * A star — the per-minute drain checking all three — was the alternative and is
 * worse: it makes the frequent job the single point of watching, so its own
 * death blinds the alarm for everything else and only the dashboard is left.
 */
export const WATCHES: Record<JobName, JobName> = {
  'broadcast-drain': 'sequence',
  sequence: 'birthdays',
  birthdays: 'broadcast-drain'
};

/**
 * Marks a job alive, and reports the outage it just ended.
 *
 * One statement, because neon-http has no interactive transactions. The
 * `CASE` reads `job_run.alerted_at` — the *existing* row, which Postgres
 * re-evaluates against the latest committed version after taking the row lock.
 * So of two concurrent successes exactly one sees an open alert and gets a
 * non-null `recovered_from` back, and only that one mails.
 *
 * A CTE snapshot (`WITH prev AS (SELECT ...)`) is the obvious way to read the
 * previous state and is wrong here: under READ COMMITTED the CTE holds the
 * statement's snapshot while the upsert re-reads the locked row, so both
 * callers would see the alert still open and both would mail. That is the one
 * guarantee it would have been added for.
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

    const since = new Date(recoveredFrom);
    const sent = await sendEmail(
      recipients,
      jobHealthEmail({
        kind: 'recovered',
        label: JOBS[job].label,
        lastSuccessAt: since,
        ageSeconds: Math.max(0, Math.round((Date.now() - since.getTime()) / 1000)),
        consequence: JOBS[job].consequence
      })
    );
    if (!sent.ok) console.error(`job-health: recovery mail for ${job} failed: ${sent.error}`);
  } catch (e) {
    // Never throws: this runs after a cron handler has already done the real
    // work, and losing a heartbeat must not turn a successful run into a 500.
    console.error(`job-health: recording ${job} failed`, e);
  }
}

/**
 * Alerts if `job` has gone quiet, at most once per cooldown.
 *
 * Claim before sending, like everything else here that mails: the UPDATE both
 * tests staleness and takes the right to alert, so two requests arriving
 * together produce one mail rather than two. A job with no row matches nothing,
 * which is what makes "never ran never alerts" structural rather than a branch
 * somebody can delete.
 *
 * A failed send deliberately leaves the claim in place. The cooldown then
 * doubles as the retry interval — releasing it would turn a Resend outage into
 * a per-minute mail storm from the drain.
 */
export async function checkJobHealth(job: JobName, origin: string): Promise<void> {
  try {
    // Gate before the claim, so a preview never marks a job as alerted and
    // then leaves production's cooldown suppressing the real alarm.
    const recipients = alertRecipients(origin);
    if (!recipients) return;

    const { staleAfterSeconds, cooldownSeconds, label, consequence } = JOBS[job];
    const claimed = await db.execute<{ last_success_at: string }>(sql`
      UPDATE job_run SET "alerted_at" = now()
      WHERE "job" = ${job}
        AND "last_success_at" < now() - make_interval(secs => ${staleAfterSeconds})
        AND ("alerted_at" IS NULL OR "alerted_at" < now() - make_interval(secs => ${cooldownSeconds}))
      RETURNING "last_success_at"
    `);

    const row = claimed.rows[0];
    if (!row) return; // fresh, missing, or already alerted inside the cooldown

    const lastSuccessAt = new Date(row.last_success_at);
    const sent = await sendEmail(
      recipients,
      jobHealthEmail({
        kind: 'down',
        label,
        lastSuccessAt,
        ageSeconds: Math.max(0, Math.round((Date.now() - lastSuccessAt.getTime()) / 1000)),
        consequence
      })
    );
    if (!sent.ok) console.error(`job-health: outage mail for ${job} failed: ${sent.error}`);
  } catch (e) {
    console.error(`job-health: checking ${job} failed`, e);
  }
}

/**
 * Every job's current state, for the admin dashboard.
 *
 * The age comes from the database rather than from comparing a fetched
 * timestamp against the app's clock, so what the page shows and what the alert
 * decides can never disagree by a clock skew.
 */
export async function jobHealth(): Promise<JobHealthRow[]> {
  const rows = await db
    .select({
      job: jobRun.job,
      ageSeconds: sql<number>`extract(epoch from (now() - ${jobRun.lastSuccessAt}))::int`
    })
    .from(jobRun);

  const byJob = new Map(rows.map((row) => [row.job, row]));

  // Driven by JOBS, not by the table: a job that has never run has no row and
  // still has to appear, as its own state rather than as an outage.
  return (Object.keys(JOBS) as JobName[]).map((job) => {
    const row = byJob.get(job);
    if (!row) {
      return { job, label: JOBS[job].label, status: 'never', ageLabel: null };
    }
    const age = Number(row.ageSeconds);
    return {
      job,
      label: JOBS[job].label,
      status: age > JOBS[job].staleAfterSeconds ? 'stale' : 'ok',
      ageLabel: formatAge(age)
    };
  });
}

/**
 * How long between two "guests are ageing out" mails.
 *
 * Six hours, matching the sequence's own outage cooldown. The condition this
 * reports is not a spike but a backlog — a cohort too large for the window
 * drains over days — so the hourly job would otherwise mail hourly for as long
 * as it took, and the fourth identical mail is where somebody writes a filter
 * rule that also eats the first one next time.
 */
const AGED_OUT_COOLDOWN_SECONDS = 6 * 60 * 60;

/**
 * Mails when guests reached the end of the sending window unsent.
 *
 * Lives here rather than in `sequence.ts` because this is the module that owns
 * platform alerting: the production-origin gate, the recipient list, and the
 * discipline that an alert never throws into the job that raised it.
 *
 * The cooldown is `consumeRateLimit` rather than a column of its own. A
 * fixed-window counter over a key is exactly what "at most one of these every
 * six hours" is, the table already exists for the SMS spend caps, and the
 * alternative — persisting a timestamp somewhere — would be a second source of
 * truth about a number that is already derivable from `offer`.
 *
 * Ordering matters and is the same as `checkJobHealth`'s: the origin gate comes
 * *before* the cooldown is spent, so a preview can never burn the window and
 * leave production silent for six hours.
 */
export async function alertAgedOut(
  counts: { reminders: number; reviewRequests: number; bandHours: number },
  origin: string
): Promise<void> {
  try {
    if (counts.reminders + counts.reviewRequests <= 0) return;

    const recipients = alertRecipients(origin);
    if (!recipients) return;

    if (!(await consumeRateLimit('sequence:aged-out-alert', 1, AGED_OUT_COOLDOWN_SECONDS))) return;

    const sent = await sendEmail(recipients, agedOutEmail(counts));
    if (!sent.ok) console.error(`job-health: age-out mail failed: ${sent.error}`);
  } catch (e) {
    // Never throws: it runs after a sequence that has already delivered mail,
    // and an alert about a capacity problem must not turn that run into a 500.
    console.error(
      `job-health: could not raise the age-out alert: ${e instanceof Error ? e.message : e}`
    );
  }
}
