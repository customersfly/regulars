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
  addAutomationTemplate,
  automationTemplates,
  claimBroadcastMessage,
  claimMessage,
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  findBirthdayCampaign,
  findWelcomeCampaign,
  recordMessage,
  releaseClaim,
  restoreAutomationTemplate,
  retireAutomationTemplate,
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
    expect(await claimMessage(claimFor(s))).toBeTypeOf('string');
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

  it('keeps the promo code when the caller does not mention it', async () => {
    // A caller that only edits the description must not clear the code —
    // `promoCode ?? null` would wipe it on every save that omits the field.
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: 'WELCOME10' });
    await ensureWelcomeCampaign(rest.id, { description: 'Second' });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBe('WELCOME10');
  });

  it('clears the promo code when the caller explicitly passes null', async () => {
    const rest = await makeRestaurant();
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: 'WELCOME10' });
    await ensureWelcomeCampaign(rest.id, { description: 'First', promoCode: null });

    const db = await testDb();
    const [template] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(template.promoCode).toBeNull();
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

  it('creates it sending, so provisioning needs no second visit', async () => {
    // The premise of the automation: it fires on a day nobody at the restaurant
    // is watching for, so a version that waits to be switched on is a feature
    // running at zero.
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'A free dessert',
      status: 'active'
    });
  });

  it('creates it on both channels, like the welcome offer', async () => {
    // The signup form takes SMS consent, and a birthday wish is the message
    // that most wants the channel the guest actually reads.
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'A free dessert' });

    expect((await findBirthdayCampaign(rest.id))?.channels).toBe('both');
  });

  it('honours a caller that asks for a draft, without touching an existing row', async () => {
    // The admin edit page's self-heal fills in a row for a restaurant that
    // predates the feature, whose owner has never been shown it. On-by-default
    // is about restaurants provisioned from now on, so that path asks for a
    // draft — and asking must stay a statement about creation alone, or the
    // same save would switch off an automation an owner turned on.
    const gap = await makeRestaurant();
    await ensureBirthdayCampaign(gap.id, { description: 'Filled in', statusOnCreate: 'draft' });
    expect((await findBirthdayCampaign(gap.id))?.status).toBe('draft');

    const live = await makeRestaurant();
    await ensureBirthdayCampaign(live.id, { description: 'Provisioned' });
    await ensureBirthdayCampaign(live.id, { description: 'Reworded', statusOnCreate: 'draft' });

    expect(await findBirthdayCampaign(live.id)).toMatchObject({
      description: 'Reworded',
      status: 'active'
    });
  });

  it('leaves a switched-off campaign off when its text is edited', async () => {
    // The load-bearing one for the owner's switch. `saveBirthday` goes through
    // here, so if this rewrote status an owner fixing the wording of an
    // automation they had deliberately stopped would silently restart it.
    const db = await testDb();
    const rest = await makeRestaurant();
    await ensureBirthdayCampaign(rest.id, { description: 'First' });
    await db
      .update(campaign)
      .set({ status: 'draft' })
      .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')));

    await ensureBirthdayCampaign(rest.id, { description: 'Second' });

    expect(await findBirthdayCampaign(rest.id)).toMatchObject({
      description: 'Second',
      status: 'draft'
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

describe('an automation’s offer set', () => {
  beforeEach(resetDb);

  /** The active set's descriptions, in the order a guest is shown them. */
  async function setOf(restaurantId: string) {
    const found = await findWelcomeCampaign(restaurantId);
    return (found?.offers ?? []).map((o) => o.description);
  }

  it('refuses to retire the second-to-last offer twice over', async () => {
    // PGlite is single-connection, so a genuine interleaving cannot be
    // reproduced here; the sequence is written out instead. Two retires of the
    // two remaining offers, each having read the set before either wrote: the
    // count lives inside the UPDATE, so the second finds one active offer and
    // is refused rather than leaving the automation with none.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    const [starter, dessert] = templates;

    expect(await automationTemplates(welcome.id)).toHaveLength(2); // A's read
    expect(await automationTemplates(welcome.id)).toHaveLength(2); // B's read

    const a = await retireAutomationTemplate(rest.id, welcome.id, starter.id);
    const b = await retireAutomationTemplate(rest.id, welcome.id, dessert.id);

    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: false, reason: 'last' });
    expect(await setOf(rest.id)).toEqual(['A free dessert']);
  });

  it('lets ensureCampaign send again after every offer is somehow retired', async () => {
    // The recovery path for the residual race above, and the reason the seed
    // template's id is derived from the campaign's: nothing else can name a row
    // to un-retire. Reached here by retiring past the guard on purpose.
    const db = await testDb();
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));

    // A campaign that can issue nothing reads as absent, which is what turns
    // the signup page into a 500 rather than a silent non-send.
    expect(await findWelcomeCampaign(rest.id)).toBeUndefined();

    await ensureWelcomeCampaign(rest.id, { description: 'A free tiramisù' });

    expect(await setOf(rest.id)).toEqual(['A free tiramisù']);
  });

  it('will not add an offer to another restaurant’s campaign', async () => {
    // The one writer with nothing of the restaurant's to scope by, so the pair
    // is checked outright: a template minted here would be issued to the other
    // restaurant's guests.
    const mine = await makeRestaurant();
    await makeWelcome(mine.id);
    const theirs = await makeRestaurant();
    const { campaign: theirWelcome } = await makeWelcome(theirs.id, {}, [
      { description: 'Theirs' }
    ]);

    const result = await addAutomationTemplate(mine.id, theirWelcome.id, {
      label: 'Welcome offer',
      description: 'Sneaky insert',
      promoCode: null,
      orderingUrl: null
    });

    expect(result).toEqual({ ok: false, reason: 'missing' });
    expect(await setOf(theirs.id)).toEqual(['Theirs']);
  });

  it('keeps a retired offer’s position clear of the live ones', async () => {
    // Restore puts it at the end, past the highest position in the whole set,
    // so it cannot collide with a renumbered active run.
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'First' },
      { description: 'Second' },
      { description: 'Third' }
    ]);

    await retireAutomationTemplate(rest.id, welcome.id, templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third']);

    await restoreAutomationTemplate(rest.id, welcome.id, templates[0].id);
    expect(await setOf(rest.id)).toEqual(['Second', 'Third', 'First']);

    const positions = (await automationTemplates(welcome.id)).map((t) => t.position);
    expect(new Set(positions).size).toBe(3);
  });
});
