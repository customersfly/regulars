import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_URL } from '$lib/constants';
import { resetDb, testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import { jobRun } from './db/schema';
import {
  JOBS,
  WATCHES,
  alertAgedOut,
  checkJobHealth,
  jobHealth,
  recordJobSuccess,
  runCronJob
} from './jobs';

// Two addresses so the comma-split is exercised.
const NOTIFY = 'ops@customersfly.test,second@customersfly.test';

async function reset() {
  await resetDb();
  await resetProviders();
  setEnv({ LEAD_NOTIFY_EMAIL: NOTIFY });
}

/** The origin the alert gate accepts. Anything else is a preview. */
const PROD = SITE_URL;
const PREVIEW = 'https://deploy-preview-42.customersfly.pages.dev';

/** The clock is SQL now(), so a test rewinds stored timestamps instead. */
async function ageJob(job: string, interval: string) {
  const db = await testDb();
  await db.execute(
    sql`update job_run set last_success_at = now() - ${sql.raw(`interval '${interval}'`)} where job = ${job}`
  );
}

async function ageAlert(job: string, interval: string) {
  const db = await testDb();
  await db.execute(
    sql`update job_run set alerted_at = now() - ${sql.raw(`interval '${interval}'`)} where job = ${job}`
  );
}

async function rowFor(job: string) {
  const db = await testDb();
  const [row] = await db.select().from(jobRun).where(eq(jobRun.job, job));
  return row;
}

describe('recordJobSuccess', () => {
  beforeEach(reset);

  it('writes the heartbeat on the first run and tells nobody', async () => {
    await recordJobSuccess('sequence', PROD);

    const row = await rowFor('sequence');
    expect(row?.lastSuccessAt).toBeInstanceOf(Date);
    expect(row?.alertedAt).toBeNull();
    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('moves the heartbeat forward on every later run', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');
    await recordJobSuccess('sequence', PROD);

    const row = await rowFor('sequence');
    expect(Date.now() - row!.lastSuccessAt.getTime()).toBeLessThan(60_000);
  });

  it('mails once when a job that was alerting comes back, then stays quiet', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '4 hours');
    await checkJobHealth('sequence', PROD);
    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await recordJobSuccess('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls[1][1].subject).toContain('running again');
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });

    await recordJobSuccess('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('says how long the job was gone, measured from before the outage', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '5 hours');
    await checkJobHealth('sequence', PROD);
    const { sendEmail } = await emailSpy();

    await recordJobSuccess('sequence', PROD);

    // recoveredFrom carries the pre-outage timestamp; lastSuccessAt has already moved.
    expect(sendEmail.mock.calls[1][1].text).toContain('5 hours');
  });
});

describe('checkJobHealth', () => {
  beforeEach(reset);

  it('says nothing about a job with no row at all', async () => {
    // Deliberate: "never deployed" is indistinguishable from "deployed a minute ago".
    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('says nothing while the job is running on time', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '30 minutes');

    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  it('mails the whole notify list in one send once the job goes quiet', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [to, message] = sendEmail.mock.calls[0];
    expect(to).toEqual(['ops@customersfly.test', 'second@customersfly.test']);
    expect(message.subject).toContain('stopped running');
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: expect.any(Date) });
  });

  it('holds each job to its own threshold', async () => {
    // 30 minutes of silence is an outage for the every-minute drain, not for the hourly sequence.
    await recordJobSuccess('broadcast-drain', PROD);
    await ageJob('broadcast-drain', '30 minutes');

    await checkJobHealth('broadcast-drain', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('does not repeat itself inside the cooldown, and does after it', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');
    await checkJobHealth('sequence', PROD);
    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await checkJobHealth('sequence', PROD);
    await checkJobHealth('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await ageAlert('sequence', '7 hours');
    await checkJobHealth('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('sends one mail when two checks arrive together', async () => {
    // PGlite is single-connection, so this is written as the interleaving:
    // check A claims the row, check B finds the claim taken.
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PROD);
    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps the claim when the send fails, so the cooldown paces the retry', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, error: 'resend is down' });

    await checkJobHealth('sequence', PROD);

    // Releasing it would turn a Resend outage into a mail attempt every minute.
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: expect.any(Date) });
  });

  it('stays silent on a preview deployment, without touching the claim', async () => {
    // A preview marking the job alerted would leave production's cooldown
    // suppressing the alarm that matters.
    await recordJobSuccess('sequence', PREVIEW);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PREVIEW);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  it('stays silent, and unclaimed, when there is nobody to tell', async () => {
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  it('does not throw, and leaves nothing claimed, when the claim query itself errors', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    // `db` is shared with every other test file this worker runs, so the spy
    // comes off in `finally` even if an assertion throws.
    const { db } = await import('$lib/server/db');
    const loggedError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('connection reset'));
    try {
      await expect(checkJobHealth('sequence', PROD)).resolves.toBeUndefined();

      expect(loggedError).toHaveBeenCalledWith('jobs: checking sequence failed: connection reset');
      const { sendEmail } = await emailSpy();
      expect(sendEmail).not.toHaveBeenCalled();
      expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
    } finally {
      broken.mockRestore();
      loggedError.mockRestore();
    }
  });
});

describe('jobHealth', () => {
  beforeEach(reset);

  it('reports every configured job, including one that has never run', async () => {
    const rows = await jobHealth();

    expect(rows.map((r) => r.job)).toEqual(['sequence', 'birthdays', 'broadcast-drain']);
    expect(rows[0]).toMatchObject({ status: 'never', ageLabel: null });
  });

  it('reads ok while fresh and stale once the threshold passes', async () => {
    await recordJobSuccess('sequence', PROD);
    expect((await jobHealth())[0]).toMatchObject({ status: 'ok', ageLabel: 'just now' });

    await ageJob('sequence', '3 hours');
    const stale = (await jobHealth())[0];
    expect(stale).toMatchObject({ status: 'stale' });
    expect(stale.ageLabel).toBe('3 hours ago');
  });
});

describe('the age-out alert', () => {
  beforeEach(reset);

  const LOSS = { reminders: 3, reviewRequests: 1, referralInvites: 0, bandHours: 3 };

  it('mails once, and then not again inside the cooldown', async () => {
    // A backlog keeps ageing out for as long as it takes to drain; without the
    // cooldown the hourly job would mail hourly for days.
    const { sendEmail } = await emailSpy();

    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [, mail] = sendEmail.mock.calls[0];
    expect(mail.subject).toContain('ageing out');
    expect(mail.text).toContain('Reminders lost: 3');
    expect(mail.text).toContain('rate rather than a running total');
  });

  it('says nothing when nothing was lost', async () => {
    const { sendEmail } = await emailSpy();
    await alertAgedOut({ reminders: 0, reviewRequests: 0, referralInvites: 0, bandHours: 3 }, PROD);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('never mails from a preview, and does not spend the cooldown either', async () => {
    // The gate comes before the cooldown is consumed, or a preview would leave
    // production silent about a real backlog for six hours.
    const { sendEmail } = await emailSpy();

    await alertAgedOut(LOSS, PREVIEW);
    expect(sendEmail).not.toHaveBeenCalled();

    await alertAgedOut(LOSS, PROD);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when there is nobody to tell', async () => {
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    const { sendEmail } = await emailSpy();
    await alertAgedOut(LOSS, PROD);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('the birthday threshold against its sampling grid', () => {
  beforeEach(reset);

  // Birthdays beat at :37 and the sequence checks at :07, so this heartbeat's
  // age is only ever observed at 30, 90, 150, 210 minutes; the threshold has to
  // fall between two of those. 150 is deliberately absent: at exactly the
  // threshold the outcome turns on drift between two statements.
  const OBSERVATIONS = [
    [30, false],
    [90, false],
    [210, true]
  ] as const;

  it.each(OBSERVATIONS)(
    'at %i minutes old — an observation the sequence actually gets — alerts: %s',
    async (ageMinutes, shouldAlert) => {
      const { sendEmail } = await emailSpy();
      await recordJobSuccess('birthdays', PROD);
      await ageJob('birthdays', `${ageMinutes} minutes`);

      await checkJobHealth('birthdays', PROD);

      expect(sendEmail.mock.calls.length > 0).toBe(shouldAlert);
    }
  );

  it('clears both neighbouring samples by half an hour', async () => {
    const threshold = JOBS.birthdays.staleAfterSeconds / 60;
    expect(threshold).toBeGreaterThan(90);
    expect(threshold).toBeLessThan(150);
    expect(Math.min(threshold - 90, 150 - threshold)).toBeGreaterThanOrEqual(30);
  });
});

describe('the ring of watchers', () => {
  const jobs = Object.keys(JOBS) as (keyof typeof JOBS)[];

  it('watches every job exactly once', async () => {
    expect(Object.keys(WATCHES).sort()).toEqual([...jobs].sort());
    expect(Object.values(WATCHES).sort()).toEqual([...jobs].sort());
  });

  it('never asks a job to watch itself', async () => {
    // A job cannot notice its own silence.
    expect(jobs.filter((job) => WATCHES[job] === job)).toEqual([]);
  });

  it('forms one cycle rather than two, so no pair can watch only each other', async () => {
    const seen = new Set<string>();
    let at = jobs[0];
    for (let i = 0; i < jobs.length; i++) {
      seen.add(at);
      at = WATCHES[at];
    }
    expect(seen.size).toBe(jobs.length);
    expect(at).toBe(jobs[0]);
  });
});

describe('a scheduled job’s request', () => {
  beforeEach(async () => {
    await reset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The request the cron Worker makes, with its bearer key unless told otherwise. */
  function event(authorization: string | null = `Bearer ${process.env.CRON_SECRET}`) {
    const request = new Request(`${PROD}/api/cron/messages`, {
      method: 'POST',
      headers: authorization ? { authorization } : {}
    });
    return { request, url: new URL(request.url) };
  }

  it('runs the work, answers its summary and marks the job alive', async () => {
    const work = vi.fn(async (origin: string) => ({ origin }));

    const response = await runCronJob('sequence', event(), work);

    expect(await response.json()).toMatchObject({ ok: true, origin: PROD });
    expect(await rowFor('sequence')).toBeDefined();
  });

  it('takes the bearer scheme in any casing', async () => {
    const work = vi.fn(async () => ({}));
    await runCronJob('sequence', event(`bearer ${process.env.CRON_SECRET}`), work);
    expect(work).toHaveBeenCalledOnce();
  });

  it.each([
    ['no key', null],
    ['a blank key', 'Bearer   '],
    ['another scheme', `Basic ${process.env.CRON_SECRET}`],
    ['the wrong key', 'Bearer not-the-secret']
  ])('refuses a caller with %s, doing nothing', async (_label, authorization) => {
    const work = vi.fn(async () => ({}));

    await expect(runCronJob('sequence', event(authorization), work)).rejects.toMatchObject({
      status: 401
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('says it is unconfigured, not unauthorized, when there is no key to match', async () => {
    setEnv({ CRON_SECRET: '' });
    const work = vi.fn(async () => ({}));

    await expect(runCronJob('sequence', event(), work)).rejects.toMatchObject({ status: 503 });
    expect(work).not.toHaveBeenCalled();
  });

  it('claims nothing and records no heartbeat when email cannot send', async () => {
    // A deployment that cannot send must never look alive.
    (await emailSpy()).isEmailConfigured.mockReturnValue(false);
    const work = vi.fn(async () => ({}));

    await expect(runCronJob('birthdays', event(), work)).rejects.toMatchObject({ status: 503 });
    expect(work).not.toHaveBeenCalled();
    const db = await testDb();
    expect(await db.select().from(jobRun)).toEqual([]);
  });
});
