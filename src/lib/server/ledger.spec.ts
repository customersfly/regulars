import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { message } from './db/schema';
import {
  claimRunMessage,
  claimScheduledMessage,
  recordMessage,
  releaseClaim,
  settleMessage,
  type RunClaim,
  type ScheduledClaim
} from './ledger';

async function scene() {
  const base = await makeWelcomedGuest();
  const off = await makeOffer({
    restaurantId: base.rest.id,
    customerId: base.cust.id,
    campaignId: base.welcome.id
  });
  return { ...base, off };
}

/** The claim for that scene's offer. */
function claimFor(s: Awaited<ReturnType<typeof scene>>, over: Partial<ScheduledClaim> = {}) {
  return {
    channel: 'email',
    kind: 'reminder',
    recipient: s.cust.email,
    restaurantId: s.rest.id,
    customerId: s.cust.id,
    campaignId: s.welcome.id,
    offerId: s.off.id,
    ...over
  } satisfies ScheduledClaim;
}

describe('claimScheduledMessage', () => {
  beforeEach(resetDb);

  it('grants the right to send exactly once', async () => {
    const s = await scene();
    const claim = claimFor(s);

    const first = await claimScheduledMessage(claim);
    expect(first).toBeTypeOf('string');
    // What makes the hourly cron safe to run twice.
    expect(await claimScheduledMessage(claim)).toBeNull();
  });

  it('writes the row as pending, before anything is sent', async () => {
    const s = await scene();
    const id = await claimScheduledMessage(claimFor(s));

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('pending');
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(1);
  });

  it('is blocked by a failed row too, not just a sent one', async () => {
    // Or a bad address is mailed hourly forever; retrying is an admin decision.
    const s = await scene();
    const claim = claimFor(s);
    const id = await claimScheduledMessage(claim);
    await settleMessage(id!, { status: 'failed', error: 'bounced' });

    expect(await claimScheduledMessage(claim)).toBeNull();
  });

  it('treats each stage and channel as its own claim', async () => {
    const s = await scene();
    expect(await claimScheduledMessage(claimFor(s))).toBeTypeOf('string');
    expect(await claimScheduledMessage(claimFor(s, { kind: 'review-request' }))).toBeTypeOf(
      'string'
    );
    expect(await claimScheduledMessage(claimFor(s, { channel: 'sms' }))).toBeTypeOf('string');
  });
});

describe('claimRunMessage', () => {
  beforeEach(resetDb);

  it('lets exactly one drain reach a recipient in a run', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);
    const claim: RunClaim = {
      channel: 'email',
      kind: 'initial',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id,
      offerId: null
    };

    expect(await claimRunMessage(claim)).toBeTypeOf('string');
    expect(await claimRunMessage(claim)).toBeNull();
  });

  it('is scoped to the run, so a later send reaches the same guest again', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const cust = await makeCustomer(rest.id);
    const first = await makeRun(broadcast.id, { status: 'done' });
    const second = await makeRun(broadcast.id);
    const base = {
      channel: 'email',
      kind: 'initial',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      offerId: null
    } satisfies Omit<RunClaim, 'runId'>;

    expect(await claimRunMessage({ ...base, runId: first.id })).toBeTypeOf('string');
    expect(await claimRunMessage({ ...base, runId: second.id })).toBeTypeOf('string');
  });
});

describe('settleMessage', () => {
  beforeEach(resetDb);

  it('records a send with its provider handle', async () => {
    const s = await scene();
    const id = await claimScheduledMessage(claimFor(s));
    await settleMessage(id!, { status: 'sent', providerId: 're_123' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('sent');
    expect(row.providerId).toBe('re_123');
    expect(row.sentAt).toBeInstanceOf(Date);
    expect(row.error).toBeNull();
  });

  it('leaves no sentAt on an outcome that never went out', async () => {
    const s = await scene();
    const id = await claimScheduledMessage(claimFor(s));
    await settleMessage(id!, { status: 'skipped', error: 'offer state changed before send' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('skipped');
    expect(row.sentAt).toBeNull();
    expect(row.error).toBe('offer state changed before send');
  });

  it('leaves attempts alone, since bumping it belongs to the retry path', async () => {
    const s = await scene();
    const id = await claimScheduledMessage(claimFor(s));
    await settleMessage(id!, { status: 'failed', error: 'nope' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.attempts).toBe(1);
  });

  it('never throws, because losing the run is worse than losing the record', async () => {
    await expect(
      settleMessage('00000000-0000-4000-8000-000000000000', { status: 'sent' })
    ).resolves.toBeUndefined();
  });
});

describe('recordMessage', () => {
  beforeEach(resetDb);

  it('writes an outcome directly, without a claim', async () => {
    const s = await scene();
    await recordMessage({
      ...claimFor(s),
      kind: 'initial',
      status: 'sent',
      providerId: 're_abc'
    });

    const db = await testDb();
    const [row] = await db.select().from(message);
    expect(row.status).toBe('sent');
    expect(row.providerId).toBe('re_abc');
  });

  it('never throws, so a ledger failure cannot break the guest’s signup', async () => {
    await expect(
      recordMessage({
        channel: 'email',
        kind: 'initial',
        recipient: 'x@test.dev',
        restaurantId: '00000000-0000-4000-8000-000000000000',
        customerId: '00000000-0000-4000-8000-000000000000',
        campaignId: '00000000-0000-4000-8000-000000000000',
        status: 'sent'
      })
    ).resolves.toBeUndefined();
  });
});

describe('releaseClaim', () => {
  beforeEach(resetDb);

  it('removes the row so the recipient is owed their mail again', async () => {
    const s = await scene();
    const id = await claimScheduledMessage(claimFor(s));
    await releaseClaim(id!);

    const db = await testDb();
    expect(await db.select().from(message)).toHaveLength(0);
    expect(await claimScheduledMessage(claimFor(s))).toBeTypeOf('string');
  });

  it('never throws on an id that is already gone', async () => {
    await expect(releaseClaim('00000000-0000-4000-8000-000000000000')).resolves.toBeUndefined();
  });
});
