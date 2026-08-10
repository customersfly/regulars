import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import {
  broadcastStopped,
  campaignsNeedingDrain,
  cancelBroadcast,
  countRecipients,
  deleteBroadcast,
  deleteTemplate,
  ensureRun,
  promoteScheduled,
  saveBroadcast,
  SENDS_PER_DAY,
  startBroadcast
} from './broadcasts';
import { campaign, campaignRun, message, offer } from './db/schema';
import { consumeRateLimit } from './rate-limit';

async function statusOf(campaignId: string) {
  const db = await testDb();
  const [row] = await db.select().from(campaign).where(eq(campaign.id, campaignId));
  return row;
}

describe('countRecipients', () => {
  beforeEach(resetDb);

  it('counts the opted-in guests', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() });

    expect(await countRecipients(rest.id)).toBe(2);
  });

  it('freezes the audience at a moment, so mid-drain signups do not join', async () => {
    // Without this the run has no terminating set and plannedRecipients is a
    // lie the progress bar keeps chasing.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { createdAt: daysFromNow(-2) });
    await makeCustomer(rest.id, { createdAt: daysFromNow(1) });

    expect(await countRecipients(rest.id)).toBe(2);
    expect(await countRecipients(rest.id, { before: new Date() })).toBe(1);
  });

  it('skips a guest already holding a live offer when the send carries one', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const holder = await makeCustomer(rest.id);
    await makeCustomer(rest.id); // empty-handed
    await makeOffer({ restaurantId: rest.id, customerId: holder.id, campaignId: welcome.id });

    expect(await countRecipients(rest.id, { isOfferDrop: true })).toBe(1);
    // An announcement carries no offer, so nobody is excluded.
    expect(await countRecipients(rest.id, { isOfferDrop: false })).toBe(2);
  });

  it('includes a guest whose offer has expired or been used', async () => {
    // The exclusion is about not stacking live codes, not about who has ever
    // had one — otherwise a guest who redeemed becomes permanently unreachable.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const spent = await makeCustomer(rest.id);
    const lapsed = await makeCustomer(rest.id);
    await makeOffer(
      { restaurantId: rest.id, customerId: spent.id, campaignId: welcome.id },
      { redeemedAt: new Date() }
    );
    await makeOffer(
      { restaurantId: rest.id, customerId: lapsed.id, campaignId: welcome.id },
      { expiresAt: daysFromNow(-1) }
    );

    expect(await countRecipients(rest.id, { isOfferDrop: true })).toBe(2);
  });

  it('lets a run past the offers it minted itself, and no others', async () => {
    // The drain mints before it claims, so a run meets its own offers on every
    // tick after the first. If they excluded their holders, a rate-limit refund
    // or a crash between mint and claim would strand that recipient for good.
    // Every other live offer must still block — including one with no run at
    // all, where a `<>` test would answer NULL and quietly let them through,
    // which is why the exemption is `is distinct from`.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const drop = await makeBroadcast(rest.id, { templateId: (await makeTemplate(rest.id)).id });
    const mine = await makeRun(drop.id);
    // Its own campaign: `campaign_run_live_uq` allows a campaign only one live
    // run, and two drops overlapping is exactly the case that matters here.
    const earlier = await makeBroadcast(rest.id, { templateId: (await makeTemplate(rest.id)).id });
    const other = await makeRun(earlier.id);

    const held = await makeCustomer(rest.id);
    const welcomed = await makeCustomer(rest.id);
    const elsewhere = await makeCustomer(rest.id);
    await makeCustomer(rest.id); // empty-handed
    await makeOffer({
      restaurantId: rest.id,
      customerId: held.id,
      campaignId: drop.id,
      runId: mine.id
    });
    await makeOffer({ restaurantId: rest.id, customerId: welcomed.id, campaignId: welcome.id });
    await makeOffer({
      restaurantId: rest.id,
      customerId: elsewhere.id,
      campaignId: earlier.id,
      runId: other.id
    });

    // Without the exemption all three are excluded; with it, only this run's
    // own holder comes back.
    expect(await countRecipients(rest.id, { isOfferDrop: true })).toBe(1);
    expect(await countRecipients(rest.id, { isOfferDrop: true, exemptRunId: mine.id })).toBe(2);
  });
});

describe('saveBroadcast', () => {
  beforeEach(resetDb);

  const input = {
    name: 'Tuesday',
    channels: 'email' as const,
    smsBody: '',
    subject: 'Come in',
    body: 'We miss you.',
    templateId: null,
    offerEndsAt: null
  };

  it('creates a draft and then edits it in place', async () => {
    const rest = await makeRestaurant();
    const created = await saveBroadcast(rest.id, input);
    expect(created.ok).toBe(true);
    const id = created.ok ? created.id : '';

    const again = await saveBroadcast(rest.id, { ...input, subject: 'Changed' }, id);
    expect(again).toEqual({ ok: true, id });
    expect((await statusOf(id)).subject).toBe('Changed');
  });

  it('creates it with its follow-ups on email, whatever the column default is', async () => {
    // `sequence_channels` defaults to 'both', and the sequence stages hang off
    // whichever campaign issued the offer — so an offer drop's reminder and
    // review request would text on a broadcast the owner composed as
    // email-only. No switch reaches this row either: "Reminder & review texts"
    // is on the welcome offer's page and `toggleSequenceText` refuses every
    // other type. Hence the explicit write, and hence this test.
    const db = await testDb();
    const rest = await makeRestaurant();
    const created = await saveBroadcast(rest.id, { ...input, channels: 'both' });
    const id = created.ok ? created.id : '';

    const [row] = await db
      .select({ channels: campaign.channels, sequence: campaign.sequenceChannels })
      .from(campaign)
      .where(eq(campaign.id, id));
    expect(row).toEqual({ channels: 'both', sequence: 'email' });
  });

  it('refuses to edit a broadcast that is already going out', async () => {
    // The ledger cites this campaign's copy; letting it change mid-flight
    // would make the record disagree with what guests received.
    const rest = await makeRestaurant();
    const sending = await makeBroadcast(rest.id, { status: 'sending' });
    const refused = { ok: false, reason: 'not-editable' };
    expect(await saveBroadcast(rest.id, input, sending.id)).toEqual(refused);

    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await saveBroadcast(rest.id, input, sent.id)).toEqual(refused);
  });

  it('refuses a template belonging to another restaurant', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const stolen = await makeTemplate(theirs.id);

    await expect(saveBroadcast(mine.id, { ...input, templateId: stolen.id })).resolves.toEqual({
      ok: false,
      reason: 'not-editable'
    });
  });

  it("refuses to move a scheduled offer's end date before the send time", async () => {
    // The schedule guard in startBroadcast only runs when the schedule is set;
    // a scheduled campaign stays editable, so without this a later save could
    // quietly arrange for every guest to receive an already-expired offer.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const ends = daysFromNow(10);
    const scheduled = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(7),
      templateId: template.id,
      offerEndsAt: ends
    });

    const result = await saveBroadcast(
      rest.id,
      { ...input, templateId: template.id, offerEndsAt: daysFromNow(3) },
      scheduled.id
    );

    expect(result).toEqual({ ok: false, reason: 'offer-ends-before-send' });
    // A refusal, not a partial write.
    expect((await statusOf(scheduled.id)).offerEndsAt).toEqual(ends);
  });

  it('accepts an end date that still outlives the scheduled send', async () => {
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const scheduled = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(7),
      templateId: template.id,
      offerEndsAt: daysFromNow(10)
    });

    const later = daysFromNow(14);
    const result = await saveBroadcast(
      rest.id,
      { ...input, templateId: template.id, offerEndsAt: later },
      scheduled.id
    );

    expect(result).toEqual({ ok: true, id: scheduled.id });
    expect((await statusOf(scheduled.id)).offerEndsAt).toEqual(later);
  });
});

describe('deleteBroadcast', () => {
  beforeEach(resetDb);

  it('deletes a draft only', async () => {
    const rest = await makeRestaurant();
    const draft = await makeBroadcast(rest.id);
    expect(await deleteBroadcast(rest.id, draft.id)).toBe(true);

    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await deleteBroadcast(rest.id, sent.id)).toBe(false);
  });

  it('refuses another restaurant’s draft', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const draft = await makeBroadcast(theirs.id);
    expect(await deleteBroadcast(mine.id, draft.id)).toBe(false);
  });
});

describe('the offer library', () => {
  beforeEach(resetDb);

  it('deletes a template no broadcast has used', async () => {
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    expect(await deleteTemplate(rest.id, template.id)).toBe(true);
  });

  it('refuses to delete a template a broadcast is built on', async () => {
    // The RESTRICT foreign key is what actually enforces this; the function's
    // job is to turn the violation into a calm `false` for the UI.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    await makeBroadcast(rest.id, { templateId: template.id });

    expect(await deleteTemplate(rest.id, template.id)).toBe(false);
  });

  it('refuses another restaurant’s template', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const template = await makeTemplate(theirs.id);

    expect(await deleteTemplate(mine.id, template.id)).toBe(false);
  });
});

describe('ensureRun', () => {
  beforeEach(resetDb);

  it('creates a run when there is none', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const id = await ensureRun(broadcast.id, 42);

    const db = await testDb();
    const [run] = await db.select().from(campaignRun).where(eq(campaignRun.id, id));
    expect(run.status).toBe('running');
    expect(run.plannedRecipients).toBe(42);
  });

  it('returns the live run rather than starting a second one', async () => {
    // Idempotent because the drain calls it to self-heal a `sending` campaign
    // that has no run — every tick would otherwise start another.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const first = await ensureRun(broadcast.id, 10);
    const second = await ensureRun(broadcast.id, 99);
    expect(second).toBe(first);

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  it('starts a new run once the previous one has finished', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const done = await makeRun(broadcast.id, { status: 'done' });
    const fresh = await ensureRun(broadcast.id, 5);
    expect(fresh).not.toBe(done.id);
  });
});

describe('startBroadcast', () => {
  beforeEach(resetDb);

  async function ready() {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    return { rest, broadcast };
  }

  it('sends now: the campaign starts sending and gets a run sized to the audience', async () => {
    const { rest, broadcast } = await ready();
    await makeCustomer(rest.id);

    const result = await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });
    expect(result).toEqual({ ok: true, scheduled: false });
    expect((await statusOf(broadcast.id)).status).toBe('sending');

    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.plannedRecipients).toBe(2);
  });

  it('schedules for later without starting a run', async () => {
    const { rest, broadcast } = await ready();
    const when = daysFromNow(1);

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id, scheduledFor: when }))
      .toEqual({ ok: true, scheduled: true });

    const row = await statusOf(broadcast.id);
    expect(row.status).toBe('scheduled');
    expect(row.scheduledFor).toEqual(when);

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(0);
  });

  it('refuses a schedule in the past rather than silently sending now', async () => {
    const { rest, broadcast } = await ready();
    expect(
      await startBroadcast({
        restaurantId: rest.id,
        campaignId: broadcast.id,
        scheduledFor: daysFromNow(-1)
      })
    ).toEqual({ ok: false, reason: 'past-schedule' });
    expect((await statusOf(broadcast.id)).status).toBe('draft');
  });

  it('refuses to send an offer whose fixed end date has already passed', async () => {
    // The end date was validated when the draft was *saved*, which may be
    // weeks before someone presses Send — without this, every guest would
    // receive a code that is expired on arrival.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const template = await makeTemplate(rest.id);
    const stale = await makeBroadcast(rest.id, {
      templateId: template.id,
      offerEndsAt: daysFromNow(-1)
    });

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: stale.id })).toEqual({
      ok: false,
      reason: 'offer-ended'
    });
    expect((await statusOf(stale.id)).status).toBe('draft');
  });

  it('refuses a schedule that lands after the offer has ended', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      templateId: template.id,
      offerEndsAt: daysFromNow(2)
    });

    expect(
      await startBroadcast({
        restaurantId: rest.id,
        campaignId: broadcast.id,
        scheduledFor: daysFromNow(3)
      })
    ).toEqual({ ok: false, reason: 'offer-ended' });
    // The same schedule inside the offer's lifetime is fine.
    expect(
      await startBroadcast({
        restaurantId: rest.id,
        campaignId: broadcast.id,
        scheduledFor: daysFromNow(1)
      })
    ).toEqual({ ok: true, scheduled: true });
  });

  it('lets only one of two submissions start the same broadcast', async () => {
    // The compare-and-set. Sequential here because PGlite serialises, which is
    // the same ordering two concurrent requests would resolve into.
    const { rest, broadcast } = await ready();
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: true,
      scheduled: false
    });
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'not-startable'
    });

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  it('puts the broadcast back to draft when it is over the daily limit', async () => {
    // The compensating write. The status flip happens before the rate limit is
    // consumed, so a rejection has to undo it — neon-http has no transaction to
    // roll back.
    const { rest, broadcast } = await ready();
    for (let i = 0; i < SENDS_PER_DAY; i++) {
      await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400);
    }

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'rate-limited'
    });

    const row = await statusOf(broadcast.id);
    expect(row.status).toBe('draft');
    expect(row.scheduledFor).toBeNull();
    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(0);
  });

  it('does not spend an allowance on a broadcast that never started', async () => {
    // The reason the CAS comes first: the loser of a double-click must not
    // burn one of the day's sends.
    const { rest, broadcast } = await ready();
    await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });
    await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });

    // One send consumed, so SENDS_PER_DAY - 1 remain.
    for (let i = 0; i < SENDS_PER_DAY - 1; i++) {
      expect(await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400)).toBe(true);
    }
    expect(await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400)).toBe(false);
  });

  it.each([
    ['paused', async () => ({ pausedAt: new Date() })],
    ['demo', async () => ({ isDemo: true })]
  ])('refuses to start from a %s restaurant', async (reason, over) => {
    const rest = await makeRestaurant(await over());
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason
    });
    expect((await statusOf(broadcast.id)).status).toBe('draft');
  });

  it('refuses when there is nobody to send to', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'no-recipients'
    });
  });

  it('counts the offer-drop audience, not the whole list', async () => {
    // The number in the confirmation dialog has to be the number that gets
    // mailed, or the owner watches the progress stop short and reads it as
    // lost mail.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const holder = await makeCustomer(rest.id);
    await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: holder.id, campaignId: welcome.id });
    const template = await makeTemplate(rest.id);
    const drop = await makeBroadcast(rest.id, { templateId: template.id });

    await startBroadcast({ restaurantId: rest.id, campaignId: drop.id });

    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.plannedRecipients).toBe(1);
  });

  it('refuses another restaurant’s broadcast', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id);
    const broadcast = await makeBroadcast(theirs.id);

    expect(await startBroadcast({ restaurantId: mine.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'not-startable'
    });
  });
});

describe('cancelBroadcast', () => {
  beforeEach(resetDb);

  it('stops the campaign and its live run together', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);
    expect((await statusOf(broadcast.id)).status).toBe('cancelled');

    const db = await testDb();
    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(after.status).toBe('cancelled');
    expect(after.finishedAt).toBeInstanceOf(Date);
  });

  it('deletes the never-mailed offers of a cancelled run, and only those', async () => {
    // A crash between mint and claim, or a 429 refund the run never got to
    // retry, leaves an offer with no message row. A live run's next tick
    // adopts it (`exemptRunId`) — a cancelled run has no next tick, so the
    // orphan would sit live, excluding its holder from every future offer drop
    // until it expired. The mailed offer must survive untouched: its message
    // row cascades from offer_id, so deleting it would eat the ledger.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const mailed = await makeCustomer(rest.id);
    const refunded = await makeCustomer(rest.id);

    const mailedOffer = await makeOffer({
      restaurantId: rest.id,
      customerId: mailed.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    const ledgerRow = await makeMessage({
      restaurantId: rest.id,
      customerId: mailed.id,
      campaignId: broadcast.id,
      offerId: mailedOffer.id,
      runId: run.id,
      recipient: mailed.email
    });
    const orphan = await makeOffer({
      restaurantId: rest.id,
      customerId: refunded.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    // A bystander: another broadcast's un-mailed offer, identical in every way
    // except the run it belongs to. The sweep is scoped to the cancelled run,
    // and this is the row that proves it — without the scoping, cancelling one
    // broadcast would eat every in-flight offer in the database.
    const otherBroadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: (await makeTemplate(rest.id)).id
    });
    const otherRun = await makeRun(otherBroadcast.id);
    const bystander = await makeOffer({
      restaurantId: rest.id,
      customerId: refunded.id,
      campaignId: otherBroadcast.id,
      runId: otherRun.id
    });

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.id, orphan.id))).toHaveLength(0);
    expect(await db.select().from(offer).where(eq(offer.id, mailedOffer.id))).toHaveLength(1);
    expect(await db.select().from(message).where(eq(message.id, ledgerRow.id))).toHaveLength(1);
    const [spared] = await db.select().from(offer).where(eq(offer.id, bystander.id));
    expect(spared).toBeDefined();
    expect(spared.expiresAt.getTime()).toBe(bystander.expiresAt.getTime());
  });

  it('expires a failed send’s offer, so the guest is not locked out of future drops', async () => {
    // A bounced address settles `failed`, and cancelling closes the retry door
    // for good — RESENDABLE_CAMPAIGN excludes 'cancelled'. Deleting would
    // cascade away the failed row, which is the record; expiring keeps the
    // books and frees the guest, who otherwise waits out a code they never
    // received before any offer drop can reach them again.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const bounced = await makeCustomer(rest.id);

    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: bounced.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: bounced.id,
        campaignId: broadcast.id,
        offerId: off.id,
        runId: run.id,
        recipient: bounced.email
      },
      { status: 'failed', error: 'invalid recipient' }
    );

    expect(await countRecipients(rest.id, { isOfferDrop: true })).toBe(0);
    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after).toBeDefined();
    expect(after.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    // The record of the failure still cites a real offer.
    expect(await db.select().from(message).where(eq(message.offerId, off.id))).toHaveLength(1);
    // And the guest is reachable by the next offer drop.
    expect(await countRecipients(rest.id, { isOfferDrop: true })).toBe(1);
  });

  it('keeps a delivered offer at full length even when the webhook failed it', async () => {
    // `failed` does not mean unreceived. The Resend webhook flips a delivered
    // send to `failed` on a complaint — deliberately, keeping deliveredAt,
    // because the mailbox's verdict is the later, truer fact. That guest has
    // the code in their inbox; expiring it on cancel would kill a promise they
    // can see. A bounce is the opposite case: Resend accepted the message
    // (sentAt set) but the mailbox refused it, deliveredAt stays null, and the
    // guest holds nothing — so that offer must still be expired.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const complained = await makeCustomer(rest.id);
    const bounced = await makeCustomer(rest.id);

    const delivered = await makeOffer({
      restaurantId: rest.id,
      customerId: complained.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: complained.id,
        campaignId: broadcast.id,
        offerId: delivered.id,
        runId: run.id,
        recipient: complained.email
      },
      {
        status: 'failed',
        error: 'email.complained',
        sentAt: new Date(),
        deliveredAt: new Date()
      }
    );

    const undelivered = await makeOffer({
      restaurantId: rest.id,
      customerId: bounced.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: bounced.id,
        campaignId: broadcast.id,
        offerId: undelivered.id,
        runId: run.id,
        recipient: bounced.email
      },
      { status: 'failed', error: 'email.bounced: Permanent/General', sentAt: new Date() }
    );

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    const [kept] = await db.select().from(offer).where(eq(offer.id, delivered.id));
    expect(kept.expiresAt.getTime()).toBe(delivered.expiresAt.getTime());
    const [freed] = await db.select().from(offer).where(eq(offer.id, undelivered.id));
    expect(freed.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('sweeps a run that closed done before the cancel’s own update landed', async () => {
    // The close race, at the function level: a drain wins finishIfDrained
    // between the campaign flip and the run flip, so the run is `done` by the
    // time cancelBroadcast's update looks for `running` and wins nothing. The
    // sweep keys on the campaign's runs, not on that update's winners — so the
    // guest whose send failed is still freed.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id, { status: 'done', finishedAt: new Date() });
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: broadcast.id,
        offerId: off.id,
        runId: run.id,
        recipient: cust.email
      },
      { status: 'failed', error: 'email.bounced: Permanent/General', sentAt: new Date() }
    );

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('leaves a pending send’s offer alone — the mail may still land', async () => {
    // A `pending` row is a send possibly in flight this second. Its offer must
    // survive the cancel untouched, and at full length: the guest may be
    // holding that code in their inbox moments from now.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const inFlight = await makeCustomer(rest.id);

    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: inFlight.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: inFlight.id,
        campaignId: broadcast.id,
        offerId: off.id,
        runId: run.id,
        recipient: inFlight.email
      },
      { status: 'pending' }
    );

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after.expiresAt.getTime()).toBe(off.expiresAt.getTime());
  });

  it('leaves a redeemed offer alone even without a message row', async () => {
    // Should never happen — a code that was never sent cannot be typed at the
    // till — but a redemption is a fact about the till, not the outbox, and
    // facts do not get deleted on a hunch.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const cust = await makeCustomer(rest.id);
    const redeemed = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id, runId: run.id },
      { redeemedAt: new Date() }
    );

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.id, redeemed.id))).toHaveLength(1);
  });

  it('refuses to cancel one that has already finished', async () => {
    const rest = await makeRestaurant();
    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await cancelBroadcast(rest.id, sent.id)).toBe(false);
  });

  it('cancels a schedule that has not started', async () => {
    const rest = await makeRestaurant();
    const scheduled = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(1)
    });
    expect(await cancelBroadcast(rest.id, scheduled.id)).toBe(true);
  });
});

describe('promoteScheduled', () => {
  beforeEach(resetDb);

  it('promotes a broadcast whose time has come, and leaves the future alone', async () => {
    const rest = await makeRestaurant();
    const due = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(-0.1)
    });
    const later = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(1)
    });

    expect(await promoteScheduled(new Date())).toBe(1);
    expect((await statusOf(due.id)).status).toBe('sending');
    expect((await statusOf(later.id)).status).toBe('scheduled');
  });

  it('promotes each broadcast once, so a second tick finds nothing', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(-0.1) });

    expect(await promoteScheduled(new Date())).toBe(1);
    expect(await promoteScheduled(new Date())).toBe(0);
  });
});

describe('campaignsNeedingDrain', () => {
  beforeEach(resetDb);

  it('offers a sending campaign that has no run yet, ahead of one already going', async () => {
    // NULLS FIRST. Postgres sorts NULLs last in ASC by default, which starved
    // a runless campaign behind every campaign that already had one.
    const rest = await makeRestaurant();
    const started = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(started.id, { startedAt: daysFromNow(-1) });
    const runless = await makeBroadcast(rest.id, { status: 'sending' });

    const work = await campaignsNeedingDrain(10);
    expect(work.map((w) => w.campaignId)).toEqual([runless.id, started.id]);
  });

  it('ignores anything that is not actively sending', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'draft' });
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(1) });
    await makeBroadcast(rest.id, { status: 'sent' });
    await makeBroadcast(rest.id, { status: 'cancelled' });

    expect(await campaignsNeedingDrain(10)).toHaveLength(0);
  });

  it('ignores paused and demo restaurants', async () => {
    const paused = await makeRestaurant({ pausedAt: new Date() });
    await makeBroadcast(paused.id, { status: 'sending' });
    const demo = await makeRestaurant({ isDemo: true });
    await makeBroadcast(demo.id, { status: 'sending' });

    expect(await campaignsNeedingDrain(10)).toHaveLength(0);
  });

  it('honours its limit', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'sending' });
    await makeBroadcast(rest.id, { status: 'sending' });
    await makeBroadcast(rest.id, { status: 'sending' });

    expect(await campaignsNeedingDrain(2)).toHaveLength(2);
  });
});

describe('broadcastStopped', () => {
  it('permits a resend from an automation, a send in flight, and one that finished', () => {
    expect(broadcastStopped('active', null)).toBe(false);
    expect(broadcastStopped('sending', 'running')).toBe(false);
    expect(broadcastStopped('sent', 'done')).toBe(false);
  });

  it('stops a cancelled campaign or a cancelled run', () => {
    expect(broadcastStopped('cancelled', null)).toBe(true);
    expect(broadcastStopped('sent', 'cancelled')).toBe(true);
  });

  it('is an allowlist, so a status nobody has thought of yet stops it', () => {
    // The drain asks the stricter positive question and therefore fails closed
    // by construction; spelling the permitted set out keeps the retry path
    // failing closed the same way.
    expect(broadcastStopped('draft', null)).toBe(true);
    expect(broadcastStopped('scheduled', null)).toBe(true);
    expect(broadcastStopped('some-future-status', null)).toBe(true);
    expect(broadcastStopped('sending', 'some-future-run-status')).toBe(true);
  });
});
