import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeWelcome
} from '../../tests/support/seed';
import { campaign, message, offerTemplate } from './db/schema';
import {
  claimBroadcastMessage,
  claimMessage,
  ensureWelcomeCampaign,
  findWelcomeCampaign,
  recordMessage,
  releaseClaim,
  settleMessage,
  type BroadcastClaim,
  type MessageClaim
} from './offers';

async function scene() {
  const rest = await makeRestaurant();
  const { campaign: welcome } = await makeWelcome(rest.id);
  const cust = await makeCustomer(rest.id);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, welcome, cust, off };
}

describe('claimMessage', () => {
  beforeEach(resetDb);

  it('grants the right to send exactly once', async () => {
    const { rest, welcome, cust, off } = await scene();
    const claim: MessageClaim = {
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    };

    const first = await claimMessage(claim);
    expect(first).toBeTypeOf('string');
    // The second caller is told no rather than handed a second right to send —
    // this is what makes the hourly cron safe to run twice.
    expect(await claimMessage(claim)).toBeNull();
  });

  it('writes the row as pending, before anything is sent', async () => {
    const { rest, welcome, cust, off } = await scene();
    const id = await claimMessage({
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('pending');
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(1);
  });

  it('is blocked by a failed row too, not just a sent one', async () => {
    // Deliberate: a stage that failed on its merits must not be retried
    // automatically on the next pass, or a bad address is mailed hourly
    // forever. Retrying it is an admin decision.
    const { rest, welcome, cust, off } = await scene();
    const claim: MessageClaim = {
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    };
    const id = await claimMessage(claim);
    await settleMessage(id!, { status: 'failed', error: 'bounced' });

    expect(await claimMessage(claim)).toBeNull();
  });

  it('treats each stage and channel as its own claim', async () => {
    const { rest, welcome, cust, off } = await scene();
    const base = {
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    };
    expect(await claimMessage({ ...base, channel: 'email', kind: 'reminder' })).toBeTypeOf('string');
    expect(await claimMessage({ ...base, channel: 'email', kind: 'review-request' })).toBeTypeOf(
      'string'
    );
    expect(await claimMessage({ ...base, channel: 'sms', kind: 'reminder' })).toBeTypeOf('string');
  });
});

describe('claimBroadcastMessage', () => {
  beforeEach(resetDb);

  it('lets exactly one drain reach a recipient in a run', async () => {
    // The core of the two-drain safety property. Two overlapping ticks both
    // select the same recipient; the index admits one claim and the loser
    // moves on rather than sending a second copy.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);
    const claim: BroadcastClaim = {
      channel: 'email',
      kind: 'initial',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id,
      offerId: null
    };

    expect(await claimBroadcastMessage(claim)).toBeTypeOf('string');
    expect(await claimBroadcastMessage(claim)).toBeNull();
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
    } satisfies Omit<BroadcastClaim, 'runId'>;

    expect(await claimBroadcastMessage({ ...base, runId: first.id })).toBeTypeOf('string');
    expect(await claimBroadcastMessage({ ...base, runId: second.id })).toBeTypeOf('string');
  });
});

describe('settleMessage', () => {
  beforeEach(resetDb);

  it('records a send with its provider handle', async () => {
    const { rest, welcome, cust, off } = await scene();
    const id = await claimMessage({
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });
    await settleMessage(id!, { status: 'sent', providerId: 're_123' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('sent');
    expect(row.providerId).toBe('re_123');
    expect(row.sentAt).toBeInstanceOf(Date);
    expect(row.error).toBeNull();
  });

  it('leaves no sentAt on an outcome that never went out', async () => {
    const { rest, welcome, cust, off } = await scene();
    const id = await claimMessage({
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });
    await settleMessage(id!, { status: 'skipped', error: 'offer state changed before send' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('skipped');
    expect(row.sentAt).toBeNull();
    expect(row.error).toBe('offer state changed before send');
  });

  it('leaves attempts alone, since bumping it belongs to the retry path', async () => {
    const { rest, welcome, cust, off } = await scene();
    const id = await claimMessage({
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });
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
    const { rest, welcome, cust, off } = await scene();
    await recordMessage({
      channel: 'email',
      kind: 'initial',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id,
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
    const { rest, welcome, cust, off } = await scene();
    const id = await claimMessage({
      channel: 'email',
      kind: 'reminder',
      recipient: cust.email,
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id
    });
    await releaseClaim(id!);

    const db = await testDb();
    expect(await db.select().from(message)).toHaveLength(0);
    // ...and the stage can be claimed afresh, which settling `failed` would
    // have prevented forever.
    expect(
      await claimMessage({
        channel: 'email',
        kind: 'reminder',
        recipient: cust.email,
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: welcome.id,
        offerId: off.id
      })
    ).toBeTypeOf('string');
  });

  it('never throws on an id that is already gone', async () => {
    await expect(releaseClaim('00000000-0000-4000-8000-000000000000')).resolves.toBeUndefined();
  });
});

describe('ensureWelcomeCampaign', () => {
  beforeEach(resetDb);

  it('creates the campaign and its template together', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    const found = await findWelcomeCampaign(rest.id);
    expect(found?.description).toBe('A free starter');
  });

  it('edits the text in place rather than creating a second campaign', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First' });
    await ensureWelcomeCampaign(rest.id, { description: 'Second' });

    const db = await testDb();
    expect(await db.select().from(campaign).where(eq(campaign.restaurantId, rest.id))).toHaveLength(
      1
    );
    expect((await findWelcomeCampaign(rest.id))?.description).toBe('Second');
  });

  it('keeps the expiry override when the caller does not mention it', async () => {
    // The admin form never submits this field, so `expiryDays ?? null` would
    // silently reset how long the welcome offer lasts every time somebody
    // edited the restaurant's name.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', expiryDays: 21 });
    await ensureWelcomeCampaign(rest.id, { description: 'Second' });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.expiryDays).toBe(21);
  });

  it('clears the override when the caller explicitly passes null', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', expiryDays: 21 });
    await ensureWelcomeCampaign(rest.id, { description: 'First', expiryDays: null });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.expiryDays).toBeNull();
  });

  it('leaves no orphaned template when it loses the race to create', async () => {
    // A concurrent request created the welcome campaign first. The loser must
    // apply its text to the survivor and clean up the template it made, or the
    // demo self-heal would leak one on every pass.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    await ensureWelcomeCampaign(rest.id, { description: 'Applied anyway' });

    const db = await testDb();
    const templates = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(templates).toHaveLength(1);
    expect((await findWelcomeCampaign(rest.id))?.description).toBe('Applied anyway');
  });
});
