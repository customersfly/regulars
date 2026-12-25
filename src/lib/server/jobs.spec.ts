import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from '#lib/wall-clock.js';
import { setEnv } from '../../tests/support/env.ts';
import { fakeEvent } from '../../tests/support/request.ts';
import {
  makeCampaign,
  makeCustomer,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
  makeRun,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { POST } from '../../routes/api/jobs/hourly/+server.ts';
import { db } from './db/index.ts';
import { jobRun, message } from './db/schema.ts';
import { runHourly, runJob, sameSecret } from './jobs.ts';

// The jobs' front door and their record: who may call, and what each run leaves in `job_run`.

const hourly = (authorization?: string) =>
  POST(
    fakeEvent({
      url: '/api/jobs/hourly',
      method: 'POST',
      body: {},
      headers: authorization ? { authorization } : {},
    }) as Parameters<typeof POST>[0],
  );

describe('the hourly endpoint', () => {
  test('is not there without JOBS_SECRET, and refuses a wrong or missing bearer', async ({
    db: _db,
  }) => {
    await expect(hourly('Bearer test-jobs-secret-but-longer')).rejects.toMatchObject({
      status: 401,
    });
    await expect(hourly('Bearer test-jobs-secreT')).rejects.toMatchObject({ status: 401 });
    await expect(hourly()).rejects.toMatchObject({ status: 401 });

    setEnv({ JOBS_SECRET: '' });
    await expect(hourly('Bearer ')).rejects.toMatchObject({ status: 404 });
  });

  test('runs every hourly job with the right bearer and records each', async ({ db: _db }) => {
    const response = await hourly('Bearer test-jobs-secret');
    expect(response.status).toBe(200);
    // In the hourly order; a job that failed would still be listed, with its error.
    expect(Object.keys(await response.json())).toEqual([
      'stale-claims',
      'scheduled-campaigns',
      'birthdays',
      'follow-ups',
      'review-counts',
      'demo-purge',
      'rate-limits',
    ]);
    expect(await db().select({ job: jobRun.job }).from(jobRun)).toHaveLength(7);
  });

  test('sends nothing without ORIGIN, and records why on the jobs that send', async ({ email }) => {
    setEnv({ ORIGIN: '' });

    await expect(hourly('Bearer test-jobs-secret')).rejects.toMatchObject({ status: 500 });
    const rows = await db().select().from(jobRun);
    expect(rows.map((r) => r.job).sort()).toEqual([
      'birthdays',
      'follow-ups',
      'scheduled-campaigns',
    ]);
    expect(rows.every((r) => r.lastError?.includes('ORIGIN'))).toBe(true);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

test('stops starting sends at SENDS_PER_REQUEST across the hourly jobs, leaving the rest owed', async ({
  email,
}) => {
  setEnv({ SENDS_PER_REQUEST: '4' });
  // A broadcast to three, left mid-list an hour ago and sent inline.
  const sender = await makeRestaurant();
  const broadcast = await makeCampaign(sender, {
    type: 'broadcast',
    subject: 'Spring menu',
    body: 'It is here.',
  });
  for (let i = 0; i < 3; i++) {
    await makeCustomer(sender, { createdAt: new Date(Date.now() - 2 * HOUR_MS) });
  }
  await makeRun(broadcast, { startedAt: new Date(Date.now() - HOUR_MS) });
  // Three reminders due.
  const r = await makeRestaurant();
  const welcome = await makeCampaign(r);
  for (let i = 0; i < 3; i++) {
    const issued = await makeOffer(await makeCustomer(r), welcome, {
      issuedAt: new Date(Date.now() - 4.5 * DAY_MS),
    });
    await makeOfferItems(issued, [{ description: 'A free dessert' }]);
  }

  const first = await runHourly({ origin: 'https://regulars.example' });
  expect(email.sendEmail).toHaveBeenCalledTimes(4);
  expect(first['follow-ups'].counts).toMatchObject({ stopped: 1 });
  expect(await db().select().from(message).where(eq(message.status, 'failed'))).toEqual([]);

  // An hour on, the broadcast counts as stalled again and the rest go out.
  await runHourly({ now: new Date(Date.now() + HOUR_MS), origin: 'https://regulars.example' });
  expect(email.sendEmail).toHaveBeenCalledTimes(6);
});

it('compares secrets by their digests, so length and content both have to match', async () => {
  expect(await sameSecret('abc', 'abc')).toBe(true);
  expect(await sameSecret('abc', 'abd')).toBe(false);
  expect(await sameSecret('abc', 'abcd')).toBe(false);
  expect(await sameSecret('', 'abc')).toBe(false);
});

describe('runJob', () => {
  test('records a failure without throwing, and the next job still runs', async ({ db: _db }) => {
    const failed = await runJob('birthdays', async () => {
      throw new Error('the database went away');
    });
    const next = await runJob('follow-ups', async () => ({ sent: 2 }));

    expect(failed).toMatchObject({ ok: false, error: 'the database went away' });
    expect(next).toMatchObject({ ok: true, counts: { sent: 2 } });
    const rows = await db().select().from(jobRun);
    expect(rows.find((r) => r.job === 'birthdays')).toMatchObject({
      lastError: 'the database went away',
      lastSucceededAt: null,
    });
    expect(rows.find((r) => r.job === 'follow-ups')).toMatchObject({
      lastError: null,
      lastCounts: { sent: 2 },
    });
  });
});
