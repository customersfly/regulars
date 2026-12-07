import { describe, expect, it } from 'vitest';
import { setEnv } from '../../tests/support/env.ts';
import { fakeEvent } from '../../tests/support/request.ts';
import { test } from '../../tests/support/test.ts';
import { POST } from '../../routes/api/jobs/hourly/+server.ts';
import { db } from './db/index.ts';
import { jobRun } from './db/schema.ts';
import { runJob, sameSecret } from './jobs.ts';

// The jobs' front door and their record: who may call, and what each run leaves in `job_run`.

const hourly = (authorization?: string) =>
	POST(
		fakeEvent({
			url: '/api/jobs/hourly',
			method: 'POST',
			body: {},
			headers: authorization ? { authorization } : {}
		}) as Parameters<typeof POST>[0]
	);

describe('the hourly endpoint', () => {
	test('is not there without JOBS_SECRET, and refuses a wrong or missing bearer', async ({
		db: _db
	}) => {
		await expect(hourly('Bearer test-jobs-secret-but-longer')).rejects.toMatchObject({
			status: 401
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
			'demo-purge'
		]);
		expect(await db().select({ job: jobRun.job }).from(jobRun)).toHaveLength(6);
	});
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
			lastSucceededAt: null
		});
		expect(rows.find((r) => r.job === 'follow-ups')).toMatchObject({
			lastError: null,
			lastCounts: { sent: 2 }
		});
	});
});
