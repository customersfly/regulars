import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_URL } from '$lib/constants';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import { jobRun } from './db/schema';
import { JOBS, WATCHES, alertAgedOut, checkJobHealth, jobHealth, recordJobSuccess } from './job-health';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);

// vi.stubEnv cannot reach $env/dynamic/private — it is a virtual module, so the
// module itself is mocked. `notify` is reassigned per test to cover the
// nobody-to-tell case, and restored by `reset` below: a spec that left it blank
// silently turned every later assertion into "nobody to mail".
const NOTIFY = 'ops@customersfly.test,second@customersfly.test';
let notify = NOTIFY;
vi.mock('$env/dynamic/private', () => ({
  get env() {
    return { LEAD_NOTIFY_EMAIL: notify };
  }
}));

async function reset() {
  await resetDb();
  await resetProviders();
  notify = NOTIFY;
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
  const [row] = await db.select().from(jobRun);
  return row?.job === job ? row : undefined;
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
    expect(sendEmail).toHaveBeenCalledTimes(1); // the outage

    await recordJobSuccess('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls[1][1].subject).toContain('running again');
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });

    // The edge has passed; a healthy run is not news.
    await recordJobSuccess('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('says how long the job was gone, measured from before the outage', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '5 hours');
    await checkJobHealth('sequence', PROD);
    const { sendEmail } = await emailSpy();

    await recordJobSuccess('sequence', PROD);

    // recoveredFrom carries the pre-outage timestamp, which is the only thing
    // that can answer "how long was it down" once lastSuccessAt has moved.
    expect(sendEmail.mock.calls[1][1].text).toContain('5 hours');
  });
});

describe('checkJobHealth', () => {
  beforeEach(reset);

  it('says nothing about a job with no row at all', async () => {
    // The deliberate blind spot. On a freshly migrated database there is no
    // row until the first success, and "never deployed" is indistinguishable
    // from "deployed a minute ago" — so this must stay silent. Asserted so
    // nobody later "fixes" it into alerting on every fresh deploy.
    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('says nothing while the job is running on time', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '30 minutes'); // well inside the 150-minute window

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
    // The drain records a heartbeat every minute, so 30 minutes of silence is
    // an outage for it and unremarkable for the hourly sequence.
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

    // The drain calls this every minute for as long as the outage lasts.
    await checkJobHealth('sequence', PROD);
    await checkJobHealth('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await ageAlert('sequence', '7 hours'); // past the 6-hour cooldown
    await checkJobHealth('sequence', PROD);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('sends one mail when two checks arrive together', async () => {
    // The real race is the admin dashboard loading while the drain ticks.
    // PGlite is single-connection so it cannot be reproduced; written out
    // instead as the interleaving it resolves into — check A claims the row,
    // check B then finds the claim already taken. That is what the UPDATE's
    // own WHERE decides, not the calling order, which is why running the two
    // calls sequentially proves the same thing a real race would.
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PROD); // check A: claims the row, mails
    await checkJobHealth('sequence', PROD); // check B: WHERE excludes it, mails nothing

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps the claim when the send fails, so the cooldown paces the retry', async () => {
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, error: 'resend is down' });

    await checkJobHealth('sequence', PROD);

    // Releasing it would turn a Resend outage into a mail attempt every minute
    // from the drain. The cooldown is the retry interval instead.
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: expect.any(Date) });
  });

  it('stays silent on a preview deployment, without touching the claim', async () => {
    // Previews run against their own database with no cron pointed at them, so
    // every one of them would otherwise mail an outage. The claim must also be
    // untouched: a preview marking the job alerted would leave production's
    // cooldown suppressing the alarm that matters.
    await recordJobSuccess('sequence', PREVIEW);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PREVIEW);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  it('stays silent, and unclaimed, when there is nobody to tell', async () => {
    notify = '';
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    await checkJobHealth('sequence', PROD);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await rowFor('sequence')).toMatchObject({ alertedAt: null });
  });

  it('does not throw, and leaves nothing claimed, when the claim query itself errors', async () => {
    // Unlike a missing heartbeat — which the OTHER job's check still catches
    // once it goes stale — a broken checkJobHealth has no cross-check watching
    // it. This is the one failure this module cannot self-heal from, so at
    // minimum it must not crash the caller and must not half-claim the row.
    await recordJobSuccess('sequence', PROD);
    await ageJob('sequence', '3 hours');

    // `db` is a process-wide singleton shared with every other test file this
    // worker runs, so the spy comes off in `finally` even if an assertion
    // throws — a stray rejection left installed would poison unrelated tests
    // mid-suite rather than just this one.
    const { db } = await import('$lib/server/db');
    const loggedError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('connection reset'));
    try {
      await expect(checkJobHealth('sequence', PROD)).resolves.toBeUndefined();

      expect(loggedError).toHaveBeenCalledWith(
        expect.stringContaining('job-health: checking sequence failed'),
        expect.any(Error)
      );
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

  const LOSS = { reminders: 3, reviewRequests: 1, bandHours: 3 };

  it('mails once, and then not again inside the cooldown', async () => {
    // The condition is a backlog, not a spike: a cohort too large for the
    // window keeps ageing out for as long as it takes to drain, and the hourly
    // job would otherwise mail hourly for days. The fourth identical mail is
    // where somebody writes a filter rule that eats the first one next time.
    const { sendEmail } = await emailSpy();

    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);
    await alertAgedOut(LOSS, PROD);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [, mail] = sendEmail.mock.calls[0];
    expect(mail.subject).toContain('ageing out');
    expect(mail.text).toContain('Reminders lost: 3');
    // Says what it is, so nobody adds the figures up across mails.
    expect(mail.text).toContain('rate rather than a running total');
  });

  it('says nothing when nothing was lost', async () => {
    const { sendEmail } = await emailSpy();
    await alertAgedOut({ reminders: 0, reviewRequests: 0, bandHours: 3 }, PROD);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('never mails from a preview, and does not spend the cooldown either', async () => {
    // The gate has to come before the cooldown is consumed. A preview that
    // burned the window would leave production silent about a real backlog for
    // six hours — the same ordering `checkJobHealth` documents for `alerted_at`.
    const { sendEmail } = await emailSpy();

    await alertAgedOut(LOSS, PREVIEW);
    expect(sendEmail).not.toHaveBeenCalled();

    await alertAgedOut(LOSS, PROD);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when there is nobody to tell', async () => {
    notify = '';
    const { sendEmail } = await emailSpy();
    await alertAgedOut(LOSS, PROD);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('the birthday threshold against its sampling grid', () => {
  beforeEach(reset);

  // Birthdays beat at :37 and the sequence checks them at :07, so this
  // heartbeat's age is only ever *observed* at 30, 90, 150, 210 minutes — the
  // threshold has to fall between two of those, not on one. At 150 it landed
  // exactly on a sample, and with the claim's strict `<` whether it fired came
  // down to which side's variable workload ran longer that hour.
  // 150 is deliberately absent: at exactly the threshold the outcome turns on
  // microseconds of drift between the two statements, which is the instability
  // being fixed rather than a behaviour to pin. Asserting it either way would
  // be a flaky test dressed as a guarantee — `clears both neighbouring samples`
  // below is what actually holds the property.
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
    // The property that makes the value robust rather than lucky: it is not
    // near 90 and not near 150, so no amount of slow work on either side moves
    // a decision across it.
    const threshold = JOBS.birthdays.staleAfterSeconds / 60;
    expect(threshold).toBeGreaterThan(90);
    expect(threshold).toBeLessThan(150);
    expect(Math.min(threshold - 90, 150 - threshold)).toBeGreaterThanOrEqual(30);
  });
});

describe('the ring of watchers', () => {
  // The point of `WATCHES` being data rather than three hardcoded strings at
  // three call sites: the properties can be asserted instead of described, so a
  // fourth job cannot be added in a way that quietly leaves something unwatched.
  const jobs = Object.keys(JOBS) as (keyof typeof JOBS)[];

  it('watches every job exactly once', async () => {
    expect(Object.keys(WATCHES).sort()).toEqual([...jobs].sort());
    expect(Object.values(WATCHES).sort()).toEqual([...jobs].sort());
  });

  it('never asks a job to watch itself', async () => {
    // A job cannot notice its own silence: whatever would run the check is
    // exactly what has stopped.
    expect(jobs.filter((job) => WATCHES[job] === job)).toEqual([]);
  });

  it('forms one cycle rather than two, so no pair can watch only each other', async () => {
    // Two jobs watching each other while a third watches itself would satisfy
    // both tests above. Walking the ring is what rules it out.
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
