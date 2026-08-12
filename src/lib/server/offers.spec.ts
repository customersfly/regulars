import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeWelcome,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { campaign, message, offerTemplate } from './db/schema';
import {
  claimBroadcastMessage,
  claimMessage,
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  findBirthdayCampaign,
  findWelcomeCampaign,
  recordMessage,
  releaseClaim,
  settleMessage,
  type BroadcastClaim,
  type MessageClaim
} from './offers';

async function scene() {
  const base = await makeWelcomedGuest();
  const off = await makeOffer({
    restaurantId: base.rest.id,
    customerId: base.cust.id,
    campaignId: base.welcome.id
  });
  return { ...base, off };
}

/**
 * The claim for that scene's offer. Every field is derived from the scene, so
 * spelling all seven out at each call site said nothing a reader needed — the
 * override is where the interesting part lives.
 */
function claimFor(s: Awaited<ReturnType<typeof scene>>, over: Partial<MessageClaim> = {}) {
  return {
    channel: 'email',
    kind: 'reminder',
    recipient: s.cust.email,
    restaurantId: s.rest.id,
    customerId: s.cust.id,
    campaignId: s.welcome.id,
    offerId: s.off.id,
    ...over
  } satisfies MessageClaim;
}

describe('claimMessage', () => {
  beforeEach(resetDb);

  it('grants the right to send exactly once', async () => {
    const s = await scene();
    const claim = claimFor(s);

    const first = await claimMessage(claim);
    expect(first).toBeTypeOf('string');
    // The second caller is told no rather than handed a second right to send —
    // this is what makes the hourly cron safe to run twice.
    expect(await claimMessage(claim)).toBeNull();
  });

  it('writes the row as pending, before anything is sent', async () => {
    const s = await scene();
    const id = await claimMessage(claimFor(s));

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
    const s = await scene();
    const claim = claimFor(s);
    const id = await claimMessage(claim);
    await settleMessage(id!, { status: 'failed', error: 'bounced' });

    expect(await claimMessage(claim)).toBeNull();
  });

  it('treats each stage and channel as its own claim', async () => {
    const s = await scene();
    expect(await claimMessage(claimFor(s))).toBeTypeOf('string');
    expect(await claimMessage(claimFor(s, { kind: 'review-request' }))).toBeTypeOf('string');
    expect(await claimMessage(claimFor(s, { channel: 'sms' }))).toBeTypeOf('string');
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
    const s = await scene();
    const id = await claimMessage(claimFor(s));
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
    const id = await claimMessage(claimFor(s));
    await settleMessage(id!, { status: 'skipped', error: 'offer state changed before send' });

    const db = await testDb();
    const [row] = await db.select().from(message).where(eq(message.id, id!));
    expect(row.status).toBe('skipped');
    expect(row.sentAt).toBeNull();
    expect(row.error).toBe('offer state changed before send');
  });

  it('leaves attempts alone, since bumping it belongs to the retry path', async () => {
    const s = await scene();
    const id = await claimMessage(claimFor(s));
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
    // `kind` widens here: a claim only ever covers a scheduled stage, but the
    // welcome send is recorded directly and is always 'initial'.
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
    const id = await claimMessage(claimFor(s));
    await releaseClaim(id!);

    const db = await testDb();
    expect(await db.select().from(message)).toHaveLength(0);
    // ...and the stage can be claimed afresh, which settling `failed` would
    // have prevented forever.
    expect(
      await claimMessage(claimFor(s))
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

  it('creates it on both channels, so a new restaurant texts like every other', async () => {
    // Migration 0019 said this to the restaurants that already existed; this is
    // the same statement for the ones provisioned afterwards. Getting it wrong
    // is invisible — the signup still works, it just quietly never texts.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    expect((await findWelcomeCampaign(rest.id))?.channels).toBe('both');
  });

  it('starts review texts on and reminder texts off', async () => {
    // The two stage columns default in opposite directions on purpose: the
    // review request follows a redemption the guest just made, the reminder is
    // an unprompted second message days later (decisions.md §30). These are DB
    // defaults rather than `AUTOMATION_DEFAULTS` keys, so this pins the schema.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });

    const found = await findWelcomeCampaign(rest.id);
    expect(found?.reminderChannels).toBe('email');
    expect(found?.reviewChannels).toBe('both');
  });

  it('still lets a caller ask for something else', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter', channels: 'email' });

    expect((await findWelcomeCampaign(rest.id))?.channels).toBe('email');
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

describe('ensureBirthdayCampaign', () => {
  beforeEach(resetDb);

  it('creates it switched off, so provisioning cannot start sending', async () => {
    // The whole premise of putting it on the owner's page at creation: they
    // find it waiting, not already mailing their guests.
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'A free dessert',
      status: 'draft'
    });
  });

  it('creates it on email alone, unlike the welcome offer', async () => {
    // A birthday text is a second, unprompted message on a channel the guest
    // has heard from once, so turning it on is the owner's call. The welcome
    // offer is the opposite case: the guest just handed over the number.
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect((await findBirthdayCampaign(rest.id))?.channels).toBe('email');
  });

  it('leaves an activated campaign active when its text is edited', async () => {
    // The load-bearing one for the owner's switch. `saveBirthday` goes through
    // here, so if this rewrote status an owner fixing a typo would silently
    // turn their own automation off.
    const db = await testDb();
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'First' });
    await db
      .update(campaign)
      .set({ status: 'active' })
      .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')));

    await ensureBirthdayCampaign(rest.id, { description: 'Second' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'Second',
      status: 'active'
    });
  });

  it('sits alongside the welcome campaign rather than replacing it', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'A free starter' });
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect((await findWelcomeCampaign(rest.id))?.description).toBe('A free starter');
    expect((await findBirthdayCampaign(rest.id))?.description).toBe('A free dessert');
  });
});
