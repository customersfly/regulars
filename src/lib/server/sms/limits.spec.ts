import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { consumeSendSmsBudget, consumeSignupSmsBudget } from './limits';

/**
 * The caps are asserted through their behaviour rather than by exporting the
 * numbers: what matters is which key each path charges and which refusal stops
 * it, not that a constant equals 500. Charging the wrong key is the failure
 * that costs money — a per-restaurant cap keyed on something shared would let
 * one restaurant spend everyone's budget.
 */

/** Runs a key up to its refusal, so a test can assert what happens after. */
async function exhaust(key: string, spend: () => Promise<boolean>): Promise<void> {
  // Rather than calling several hundred times: charge once so the row exists,
  // then park its count above any cap this module sets.
  await spend();
  const db = await testDb();
  await db.execute(sql`update rate_limit set count = 100000 where key = ${key}`);
}

describe('consumeSendSmsBudget', () => {
  beforeEach(resetDb);

  it('allows a send while both ceilings have room', async () => {
    expect(await consumeSendSmsBudget('rest-1')).toBe(true);
  });

  it('refuses when the restaurant has spent its day', async () => {
    await exhaust('sms:rest:rest-1', () => consumeSendSmsBudget('rest-1'));
    expect(await consumeSendSmsBudget('rest-1')).toBe(false);
    // ...and only that restaurant. A per-restaurant cap that stopped everyone
    // would make one busy list an outage for every other client.
    expect(await consumeSendSmsBudget('rest-2')).toBe(true);
  });

  it('refuses every restaurant once the global ceiling is spent', async () => {
    await exhaust('sms:global', () => consumeSendSmsBudget('rest-1'));
    expect(await consumeSendSmsBudget('rest-2')).toBe(false);
  });
});

describe('consumeSignupSmsBudget', () => {
  beforeEach(resetDb);

  it('allows a signup text when nothing is exhausted', async () => {
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toBe(true);
  });

  it('refuses one number that keeps resubmitting, without touching anyone else', async () => {
    await exhaust('sms:phone:+15551234567', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toBe(false);
    expect(await consumeSignupSmsBudget('+15559876543', '203.0.113.9', 'rest-1')).toBe(true);
  });

  it('refuses one browser working through a list of numbers', async () => {
    await exhaust('sms:ip:203.0.113.9', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    expect(await consumeSignupSmsBudget('+15559876543', '203.0.113.9', 'rest-1')).toBe(false);
    expect(await consumeSignupSmsBudget('+15559876543', '198.51.100.4', 'rest-1')).toBe(true);
  });

  it('does not charge the daily budget for a request the phone cap already refused', async () => {
    // The whole point of the ordering: a bot hammering one number must not be
    // able to burn the restaurant's day on sends that were never going to
    // happen. `&&` short-circuits, so the spend keys stay untouched.
    await exhaust('sms:phone:+15551234567', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    const db = await testDb();
    await db.execute(sql`delete from rate_limit where key in ('sms:rest:rest-1', 'sms:global')`);

    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toBe(false);

    const after = await db.execute<{ key: string }>(
      sql`select key from rate_limit where key in ('sms:rest:rest-1', 'sms:global')`
    );
    expect(after.rows).toEqual([]);
  });

  it('shares the daily ceilings with the scheduled sends', async () => {
    // One budget, whichever path spends it: a restaurant that texted its whole
    // day away on broadcasts has none left for signups either.
    await exhaust('sms:rest:rest-1', () => consumeSendSmsBudget('rest-1'));
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toBe(false);
  });
});
