import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { SITE_URL } from '#lib/constants.js';
import { HOUR, MINUTE } from '../../tests/support/clock';
import { testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { routeEvent, settle } from '../../tests/support/requests';
import { test as base } from '../../tests/support/test';
import { POST as birthdaysPOST } from '../../routes/api/cron/birthdays/+server';
import { POST as broadcastsPOST } from '../../routes/api/cron/broadcasts/+server';
import { POST as messagesPOST } from '../../routes/api/cron/messages/+server';
import { jobRun } from './db/schema';
import {
  JOBS,
  WATCHES,
  alertAgedOut,
  checkJobHealth,
  jobHealth,
  recordJobSuccess,
  type JobName
} from './jobs';

// Two addresses so the comma-split is exercised.
const NOTIFY = 'ops@customersfly.test,second@customersfly.test';

/** Every test here reads the notify list; `db` comes with it, emptied. */
const test = base.extend<{ notify: string }>({
  notify: async ({ db: _db }, use) => {
    setEnv({ LEAD_NOTIFY_EMAIL: NOTIFY });
    await use(NOTIFY);
  }
});

/** The origin the alert gate accepts. Anything else is a preview. */
const PROD = SITE_URL;
const PREVIEW = 'https://deploy-preview-42.customersfly.pages.dev';

/** The clock is SQL now(), so a test ages the stored timestamps instead. */
async function age(job: JobName, column: 'last_success_at' | 'alerted_at', ms: number) {
  const db = await testDb();
  await db.execute(
    sql`update job_run set ${sql.identifier(column)} = now() - make_interval(secs => ${ms / 1000}) where job = ${job}`
  );
}

async function rowFor(job: JobName) {
  const db = await testDb();
  const [row] = await db.select().from(jobRun).where(eq(jobRun.job, job));
  return row;
}

/** A job whose last success is `ms` old, as its watcher finds it. */
async function quietFor(job: JobName, ms: number, origin = PROD) {
  await recordJobSuccess(job, origin);
  await age(job, 'last_success_at', ms);
}

/** Quiets one console method for the rest of the test. */
function silence(method: 'log' | 'error') {
  const spy = vi.spyOn(console, method).mockImplementation(() => {});
  onTestFinished(() => spy.mockRestore());
}

describe('recordJobSuccess', () => {
  test('writes the heartbeat on the first run, telling nobody, and moves it on every later run', async ({
    notify: _notify,
    email
  }) => {
    await recordJobSuccess('sequence', PROD);
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });

    await age('sequence', 'last_success_at', 3 * HOUR);
    await recordJobSuccess('sequence', PROD);

    expect(Date.now() - (await rowFor('sequence')).lastSuccessAt.getTime()).toBeLessThan(MINUTE);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('mails once when a job that was alerting comes back, saying how long it was gone', async ({
    notify: _notify,
    email
  }) => {
    await quietFor('sequence', 5 * HOUR);
    await checkJobHealth('sequence', PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);

    await recordJobSuccess('sequence', PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
    const [, recovery] = email.sendEmail.mock.calls[1];
    expect(recovery.subject).toContain('running again');
    // Measured from before the outage: `lastSuccessAt` has already moved on.
    expect(recovery.text).toContain('5 hours');
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });

    await recordJobSuccess('sequence', PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe('checkJobHealth', () => {
  test('says nothing about a job with no row, or one running on time', async ({
    notify: _notify,
    email
  }) => {
    // Deliberate: "never deployed" is indistinguishable from "deployed a minute ago".
    await checkJobHealth('sequence', PROD);

    await quietFor('sequence', 30 * MINUTE);
    await checkJobHealth('sequence', PROD);

    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  test('mails the whole notify list in one send once the job goes quiet', async ({
    notify: _notify,
    email
  }) => {
    await quietFor('sequence', 3 * HOUR);

    await checkJobHealth('sequence', PROD);

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const [to, message] = email.sendEmail.mock.calls[0];
    expect(to).toEqual(['ops@customersfly.test', 'second@customersfly.test']);
    expect(message.subject).toContain('stopped running');
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: expect.any(Date) });
  });

  test('holds each job to its own threshold', async ({ notify: _notify, email }) => {
    // 30 minutes of silence is an outage for the every-minute drain, not for the hourly sequence.
    await quietFor('broadcast-drain', 30 * MINUTE);

    await checkJobHealth('broadcast-drain', PROD);

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('does not repeat itself inside the cooldown, and does after it', async ({
    notify: _notify,
    email
  }) => {
    await quietFor('sequence', 3 * HOUR);
    await checkJobHealth('sequence', PROD);
    await checkJobHealth('sequence', PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);

    await age('sequence', 'alerted_at', 7 * HOUR);
    await checkJobHealth('sequence', PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  test('keeps the claim when the send fails, so the cooldown paces the retry', async ({
    notify: _notify,
    email
  }) => {
    await quietFor('sequence', 3 * HOUR);
    email.sendEmail.mockResolvedValue({ ok: false, error: 'resend is down' });
    silence('error');

    await checkJobHealth('sequence', PROD);

    // Releasing it would turn a Resend outage into a mail attempt every minute.
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: expect.any(Date) });
  });

  test('stays silent on a preview deployment, without touching the claim', async ({
    notify: _notify,
    email
  }) => {
    // A preview marking the job alerted would leave production's cooldown
    // suppressing the alarm that matters.
    await quietFor('sequence', 3 * HOUR, PREVIEW);

    await checkJobHealth('sequence', PREVIEW);

    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  test('stays silent, and unclaimed, when there is nobody to tell', async ({
    notify: _notify,
    email
  }) => {
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    await quietFor('sequence', 3 * HOUR);

    await checkJobHealth('sequence', PROD);

    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  test('does not throw, and leaves nothing claimed, when the claim query itself errors', async ({
    notify: _notify,
    db,
    email
  }) => {
    await quietFor('sequence', 3 * HOUR);
    // `db` is shared with every other file this worker runs, so the spies come
    // off when the test ends, whatever it asserted.
    silence('error');
    const broken = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('connection reset'));
    onTestFinished(() => broken.mockRestore());

    await expect(checkJobHealth('sequence', PROD)).resolves.toBeUndefined();

    expect(broken).toHaveBeenCalledOnce();
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });
});

describe('jobHealth', () => {
  test('reports every configured job, including one that has never run', async ({
    notify: _notify
  }) => {
    const rows = await jobHealth();

    expect(rows.map((r) => r.job)).toEqual(['sequence', 'birthdays', 'broadcast-drain']);
    expect(rows[0]).toMatchObject({ status: 'never', ageLabel: null });
  });

  test('reads ok while fresh and stale once the threshold passes', async ({ notify: _notify }) => {
    await recordJobSuccess('sequence', PROD);
    expect((await jobHealth())[0]).toMatchObject({ status: 'ok', ageLabel: 'just now' });

    await age('sequence', 'last_success_at', 3 * HOUR);
    expect((await jobHealth())[0]).toMatchObject({ status: 'stale', ageLabel: '3 hours ago' });
  });
});

describe('alertAgedOut', () => {
  const LOSS = { reminders: 3, reviewRequests: 1, referralInvites: 0, bandHours: 3 };

  test('mails once, and then not again inside the cooldown', async ({ notify: _notify, email }) => {
    // A backlog keeps ageing out for as long as it takes to drain; without the
    // cooldown the hourly job would mail hourly for days.
    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const [, mail] = email.sendEmail.mock.calls[0];
    expect(mail.subject).toContain('ageing out');
    // The counts it reports; the wording is the template's.
    expect(mail.text).toMatch(/\b3\b/);
    expect(mail.text).toMatch(/\b1\b/);
  });

  test('says nothing when nothing was lost, or when there is nobody to tell', async ({
    notify: _notify,
    email
  }) => {
    await alertAgedOut({ reminders: 0, reviewRequests: 0, referralInvites: 0, bandHours: 3 }, PROD);
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    await alertAgedOut(LOSS, PROD);

    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('never mails from a preview, and does not spend the cooldown either', async ({
    notify: _notify,
    email
  }) => {
    // The gate comes before the cooldown is consumed, or a preview would leave
    // production silent about a real backlog for six hours.
    await alertAgedOut(LOSS, PREVIEW);
    expect(email.sendEmail).not.toHaveBeenCalled();

    await alertAgedOut(LOSS, PROD);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('the birthday threshold against its sampling grid', () => {
  // Birthdays beat at :37 and the sequence checks at :07, so this heartbeat's
  // age is only ever observed at 30, 90, 150, 210 minutes; the threshold has to
  // fall between two of those. 150 is deliberately absent: at exactly the
  // threshold the outcome turns on drift between two statements.
  test.for([
    { minutes: 30, alerts: false },
    { minutes: 90, alerts: false },
    { minutes: 210, alerts: true }
  ])(
    'at $minutes minutes old, an age the sequence actually observes, alerts: $alerts',
    async ({ minutes, alerts }, { notify: _notify, email }) => {
      await quietFor('birthdays', minutes * MINUTE);

      await checkJobHealth('birthdays', PROD);

      expect(email.sendEmail.mock.calls.length > 0).toBe(alerts);
    }
  );

  it('clears both neighbouring samples by half an hour', () => {
    const threshold = JOBS.birthdays.staleAfterSeconds / 60;
    expect(threshold).toBeGreaterThan(90);
    expect(threshold).toBeLessThan(150);
    expect(Math.min(threshold - 90, 150 - threshold)).toBeGreaterThanOrEqual(30);
  });
});

describe('WATCHES', () => {
  it('is one ring through every job, so none watches itself and no pair only each other', () => {
    // A job cannot notice its own silence.
    const jobs = Object.keys(JOBS) as JobName[];
    expect(Object.keys(WATCHES).sort()).toEqual([...jobs].sort());

    const seen = new Set<JobName>();
    let at = jobs[0];
    for (let i = 0; i < jobs.length; i++) {
      expect(WATCHES[at], at).not.toBe(at);
      seen.add(at);
      at = WATCHES[at];
    }
    expect(seen.size).toBe(jobs.length);
    expect(at).toBe(jobs[0]);
  });
});

describe('the cron endpoints', () => {
  interface Endpoint {
    path: string;
    job: JobName;
    /** The route's handler; `routeEvent` builds as much of its event as it reads. */
    POST: (event: never) => unknown;
  }

  const ENDPOINTS: Endpoint[] = [
    { path: '/api/cron/messages', job: 'sequence', POST: messagesPOST },
    { path: '/api/cron/birthdays', job: 'birthdays', POST: birthdaysPOST },
    { path: '/api/cron/broadcasts', job: 'broadcast-drain', POST: broadcastsPOST }
  ];

  /** The cron Worker's request, with its bearer key unless told otherwise, and how it ended. */
  async function call(
    endpoint: Endpoint,
    authorization: string | null = `Bearer ${process.env.CRON_SECRET}`
  ) {
    const event = await routeEvent(endpoint.path, {
      method: 'POST',
      headers: authorization ? { authorization } : {}
    });
    return settle(() => endpoint.POST(event as never));
  }

  test('each runs its own job through runCronJob, answers its summary and marks that job alive', async ({
    notify: _notify,
    db
  }) => {
    // The summary line each run logs is not this spec's business.
    silence('log');
    for (const [i, endpoint] of ENDPOINTS.entries()) {
      // The scheme in any casing.
      const scheme = i === 0 ? 'bearer' : 'Bearer';
      const outcome = await call(endpoint, `${scheme} ${process.env.CRON_SECRET}`);

      expect(outcome, endpoint.path).toMatchObject({ kind: 'response', status: 200 });
      if (outcome.kind !== 'response') continue;
      expect(await outcome.response.json()).toMatchObject({ ok: true });
      expect(await rowFor(endpoint.job), endpoint.job).toBeDefined();
    }
    expect(await db.select().from(jobRun)).toHaveLength(3);
  });

  test.for([
    { label: 'no key', authorization: null },
    { label: 'a blank key', authorization: 'Bearer   ' },
    { label: 'another scheme', authorization: `Basic ${process.env.CRON_SECRET}` },
    { label: 'the wrong key', authorization: 'Bearer not-the-secret' }
  ])(
    'refuses a caller with $label on every endpoint, doing nothing',
    async ({ authorization }, { db }) => {
      for (const endpoint of ENDPOINTS) {
        expect(await call(endpoint, authorization), endpoint.path).toMatchObject({
          kind: 'error',
          status: 401
        });
      }
      expect(await db.select().from(jobRun)).toEqual([]);
    }
  );

  test('says it is unconfigured, not unauthorized, when there is no key to match', async ({
    db
  }) => {
    setEnv({ CRON_SECRET: '' });

    expect(await call(ENDPOINTS[0])).toMatchObject({ kind: 'error', status: 503 });
    expect(await db.select().from(jobRun)).toEqual([]);
  });

  test('claims nothing and records no heartbeat when email cannot send', async ({ db, email }) => {
    // A deployment that cannot send must never look alive.
    email.isEmailConfigured.mockReturnValue(false);

    expect(await call(ENDPOINTS[1])).toMatchObject({ kind: 'error', status: 503 });
    expect(await db.select().from(jobRun)).toEqual([]);
  });
});
