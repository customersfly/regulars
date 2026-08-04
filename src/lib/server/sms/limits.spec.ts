import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { consumeSendSmsBudget, consumeSignupSmsBudget, refundSendSmsBudget } from './limits';

/**
 * The caps are asserted through their behaviour rather than by exporting the
 * numbers: what matters is which key each path charges and which refusal stops
 * it, not that a constant equals 500. Charging the wrong key is the failure
 * that costs money — a per-restaurant cap keyed on something shared would let
 * one restaurant spend everyone's budget.
 */

/** Runs a key up to its refusal, so a test can assert what happens after. */
async function exhaust(key: string, spend: () => Promise<unknown>): Promise<void> {
  // Rather than calling several hundred times: charge once so the row exists,
  // then park its count above any cap this module sets.
  await spend();
  const db = await testDb();
  await db.execute(sql`update rate_limit set count = 100000 where key = ${key}`);
}

async function countOf(key: string): Promise<number | null> {
  const db = await testDb();
  const rows = await db.execute<{ count: number }>(
    sql`select count from rate_limit where key = ${key}`
  );
  return rows.rows.length ? Number(rows.rows[0].count) : null;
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

  it('does not let a spent global ceiling inflate a restaurant that sent nothing', async () => {
    // The restaurant key is charged before the global one, so a global refusal
    // must give it back: an hourly job re-asking during a global outage would
    // otherwise push the restaurant's own counter past its cap on refusals
    // alone, locking it out of a window it never spent.
    await exhaust('sms:global', () => consumeSendSmsBudget('rest-1'));
    const before = await countOf('sms:rest:rest-2');
    expect(await consumeSendSmsBudget('rest-2')).toBe(false);
    expect(await consumeSendSmsBudget('rest-2')).toBe(false);
    expect(await countOf('sms:rest:rest-2')).toBe(before ?? 0);
  });

  it('holds the demo to a tighter day than a real restaurant', async () => {
    // The demo's signup form is the one public, unauthenticated surface that
    // texts strangers on demand — its old hard ceiling was 100/day, and moving
    // to the shared module must not quintuple it as a side effect.
    const db = await testDb();
    await consumeSendSmsBudget('demo-rest', { demo: true });
    await db.execute(sql`update rate_limit set count = 100 where key = 'sms:rest:demo-rest'`);
    expect(await consumeSendSmsBudget('demo-rest', { demo: true })).toBe(false);
    // The same count is nowhere near a real restaurant's cap.
    await consumeSendSmsBudget('real-rest');
    await db.execute(sql`update rate_limit set count = 100 where key = 'sms:rest:real-rest'`);
    expect(await consumeSendSmsBudget('real-rest')).toBe(true);
  });

  it('refunds both keys, floored at zero', async () => {
    await consumeSendSmsBudget('rest-1');
    expect(await countOf('sms:rest:rest-1')).toBe(1);
    expect(await countOf('sms:global')).toBe(1);
    await refundSendSmsBudget('rest-1');
    expect(await countOf('sms:rest:rest-1')).toBe(0);
    expect(await countOf('sms:global')).toBe(0);
    // A second refund cannot go negative and mint free sends.
    await refundSendSmsBudget('rest-1');
    expect(await countOf('sms:rest:rest-1')).toBe(0);
  });
});

describe('consumeSignupSmsBudget', () => {
  beforeEach(resetDb);

  it('allows a signup text when nothing is exhausted', async () => {
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toEqual({
      ok: true
    });
  });

  it('refuses one number that keeps resubmitting, without touching anyone else', async () => {
    await exhaust('sms:phone:+15551234567', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toEqual({
      ok: false,
      reason: 'abuse'
    });
    expect(await consumeSignupSmsBudget('+15559876543', '203.0.113.9', 'rest-1')).toEqual({
      ok: true
    });
  });

  it('refuses one browser working through a list of numbers', async () => {
    await exhaust('sms:ip:203.0.113.9', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    expect(await consumeSignupSmsBudget('+15559876543', '203.0.113.9', 'rest-1')).toEqual({
      ok: false,
      reason: 'abuse'
    });
    expect(await consumeSignupSmsBudget('+15559876543', '198.51.100.4', 'rest-1')).toEqual({
      ok: true
    });
  });

  it('does not charge the daily budget for a request the phone cap already refused', async () => {
    // The whole point of the ordering: a bot hammering one number must not be
    // able to burn the restaurant's day on sends that were never going to
    // happen. Each check short-circuits, so the spend keys stay untouched.
    await exhaust('sms:phone:+15551234567', () =>
      consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')
    );
    const db = await testDb();
    await db.execute(sql`delete from rate_limit where key in ('sms:rest:rest-1', 'sms:global')`);

    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toEqual({
      ok: false,
      reason: 'abuse'
    });

    const after = await db.execute<{ key: string }>(
      sql`select key from rate_limit where key in ('sms:rest:rest-1', 'sms:global')`
    );
    expect(after.rows).toEqual([]);
  });

  it('shares the daily ceilings with the scheduled sends, and names the refusal', async () => {
    // One budget, whichever path spends it: a restaurant that texted its whole
    // day away on broadcasts has none left for signups either. The reason is
    // 'budget', not 'abuse' — the caller ledgers this one, because the guest
    // it refused was real and the welcome text is never retried on its own.
    await exhaust('sms:rest:rest-1', () => consumeSendSmsBudget('rest-1'));
    expect(await consumeSignupSmsBudget('+15551234567', '203.0.113.9', 'rest-1')).toEqual({
      ok: false,
      reason: 'budget'
    });
  });
});
