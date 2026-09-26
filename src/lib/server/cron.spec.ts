import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import { runCronJob } from './cron';
import { jobRun } from './db/schema';

const ORIGIN = 'https://test.local';

/** The request the cron Worker makes, with a bearer key unless told otherwise. */
function event(authorization: string | null = `Bearer ${process.env.CRON_SECRET}`) {
  const request = new Request(`${ORIGIN}/api/cron/messages`, {
    method: 'POST',
    headers: authorization ? { authorization } : {}
  });
  return { request, url: new URL(request.url) };
}

describe('a scheduled job', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs the work, answers its summary and marks the job alive', async () => {
    const work = vi.fn(async (origin: string) => ({ origin }));

    const response = await runCronJob('sequence', event(), work);

    expect(await response.json()).toMatchObject({ ok: true, origin: ORIGIN });
    const db = await testDb();
    expect(await db.select().from(jobRun)).toMatchObject([{ job: 'sequence' }]);
  });

  it.each([
    ['no key', null],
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
