import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { findRow, resetDb, testDb } from '../../tests/support/db';
import { unpaced } from '../../tests/support/pacing';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit, rateLimitCounts } from '../../tests/support/rate-limit';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeTemplate,
  makeWelcome,
  makeWelcomedOffer
} from '../../tests/support/seed';
import {
  campaignsNeedingDrain,
  promoteScheduled,
  runDueBroadcasts,
  STALE_PENDING_MINUTES
} from './broadcast-drain';
import { cancelBroadcast } from './broadcasts';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerItem,
  offerTemplate
} from './db/schema';

const ORIGIN = 'https://test.local';

// PGlite is single-connection, so every "two drains at once" scenario is
// written as the interleaving it resolves into: claim A, claim B, settle A.

/**
 * A broadcast in flight on `channels` (email unless told otherwise), with
 * `count` guests who consented to texts as well.
 */
async function sending(
  count: number,
  opts: { channels?: string; offerDrop?: boolean; smsBody?: string } = {}
) {
  const rest = await makeRestaurant();
  const template = opts.offerDrop ? await makeTemplate(rest.id) : null;
  const broadcast = await makeBroadcast(rest.id, {
    status: 'sending',
    channels: opts.channels ?? 'email',
    smsBody: opts.smsBody ?? 'Half price wings tonight.',
    templateId: template?.id ?? null
  });
  const customers = [];
  for (let i = 0; i < count; i++) {
    customers.push(await makeCustomer(rest.id, { smsConsentAt: new Date() }));
  }
  const run = await makeRun(broadcast.id, { plannedRecipients: count });
  return { rest, broadcast, run, customers, template };
}

/** A guest who ticked the box for texts. */
function consented(over: Record<string, unknown> = {}) {
  return { smsConsentAt: new Date(), ...over };
}

async function rowsFor(runId: string) {
  const db = await testDb();
  return db.select().from(message).where(eq(message.runId, runId));
}

describe('runDueBroadcasts', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails everyone once, issues their offers, and finishes the run', async () => {
    const { broadcast, run, customers } = await sending(3, { offerDrop: true });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ due: 3, sent: 3, failed: 0, finished: true });
    expect((await sentTo()).sort()).toEqual(customers.map((c) => c.email).sort());

    const db = await testDb();
    // One ledger row and one offer per guest, both tied to this run.
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(3);

    const after = await findRow(campaignRun, run.id);
    expect(after.status).toBe('done');
    expect(after.finishedAt).toBeInstanceOf(Date);
    const c = await findRow(campaign, broadcast.id);
    expect(c.status).toBe('sent');
    expect(c.sentAt).toBeInstanceOf(Date);
  });

  it('sends an announcement without minting offers', async () => {
    const { run } = await sending(2);

    await runDueBroadcasts(ORIGIN);

    const db = await testDb();
    expect(await db.select().from(offer)).toHaveLength(0);
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows.every((r) => r.offerId === null)).toBe(true);
  });

  it('puts the guest’s own tracked link, and the template’s code, in their email', async () => {
    const { customers, template } = await sending(1, { offerDrop: true });
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ promoCode: 'WINGS50' })
      .where(eq(offerTemplate.id, template!.id));

    await runDueBroadcasts(ORIGIN);

    const [issued] = await db.select().from(offer);
    const { sendEmail } = await emailSpy();
    const [to, payload] = sendEmail.mock.calls[0];
    expect(to).toBe(customers[0].email);
    expect(payload.html).toContain('WINGS50');
    expect(payload.html).toContain(`${ORIGIN}/go/${issued.token}`);
    // Snapshotted onto the offer's gift, so a retry re-renders the same promise.
    const [gift] = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gift.promoCode).toBe('WINGS50');
  });

  it('snapshots the template’s own link onto each offer it issues', async () => {
    const { template } = await sending(1, { offerDrop: true });
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ orderingUrl: 'https://order.example/items/wings' })
      .where(eq(offerTemplate.id, template!.id));

    await runDueBroadcasts(ORIGIN);

    const [issued] = await db.select().from(offer);
    const [gift] = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gift.orderingUrl).toBe('https://order.example/items/wings');
  });

  it('leaves out a guest who signed up after the run started', async () => {
    // The audience is frozen at the run's start, or the run can never finish.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const early = await makeCustomer(rest.id, { createdAt: daysFromNow(-1) });
    await makeRun(broadcast.id, { plannedRecipients: 1 });
    // Signed up after the run took its snapshot.
    const latecomer = await makeCustomer(rest.id, { createdAt: daysFromNow(1) });

    await runDueBroadcasts(ORIGIN);

    const mailed = await sentTo();
    expect(mailed).toEqual([early.email]);
    expect(mailed).not.toContain(latecomer.email);
  });

  it('skips an opted-out guest', async () => {
    const { rest, customers } = await sending(1);
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() });

    await runDueBroadcasts(ORIGIN);

    expect(await sentTo()).toEqual([customers[0].email]);
  });

  it('does not reach a recipient another drain already claimed', async () => {
    // The anti-join, which is what makes the batch advance each tick.
    const { rest, broadcast, run, customers } = await sending(2);
    await makeMessage({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id,
      recipient: customers[0].email
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].due).toBe(1);
    expect(await sentTo()).toEqual([customers[1].email]);
  });

  it('reaches a guest already holding an offer, and mints them this run’s own', async () => {
    // `offer_customer_active_uq` keys on `coalesce(run_id, campaign_id)`, so
    // the welcome offer and this run's coexist; the message claim is the dedup.
    const { rest, run, customers } = await sending(1, { offerDrop: true });
    const { campaign: welcome } = await makeWelcome(rest.id);
    await makeOffer({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: welcome.id,
      runId: null
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ due: 1, sent: 1, finished: true });
    expect(await sentTo()).toEqual([customers[0].email]);
    const db = await testDb();
    expect(await db.select().from(offer)).toHaveLength(2);
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(1);
  });

  it('adopts the run’s own offer minted by an earlier tick', async () => {
    // A re-mint would collide with `offer_customer_active_uq`.
    const { rest, broadcast, run, customers } = await sending(2, { offerDrop: true });
    const stamped = await makeOffer({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 2, failed: 0, errors: 0, finished: true });
    const db = await testDb();
    const [row] = await db
      .select()
      .from(message)
      .where(and(eq(message.runId, run.id), eq(message.customerId, customers[0].id)));
    expect(row.status).toBe('sent');
    expect(row.offerId).toBe(stamped.id);
    // Adopted, not replaced: still one offer per guest on this run.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  it('gives the claim back when the provider declines on its own limits', async () => {
    // Settling `failed` would drop that guest for good: the anti-join tests existence, not status.
    const { run, customers } = await sending(2);
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const first = await runDueBroadcasts(ORIGIN);
    expect(first.runs[0].emailThrottled).toBe(true);
    expect(first.runs[0].finished).toBe(false);

    const db = await testDb();
    // One settled row; the refused claim was deleted rather than left behind.
    expect(await db.select().from(message).where(eq(message.runId, run.id))).toHaveLength(1);

    // Next tick, with the limit lifted, reaches the guest who was refused.
    sendEmail.mockResolvedValue({ ok: true, id: 're_2' });
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0].finished).toBe(true);

    const settled = await db.select().from(message).where(eq(message.runId, run.id));
    expect(settled).toHaveLength(2);
    expect(settled.every((r) => r.status === 'sent')).toBe(true);
    expect(settled.map((r) => r.recipient).sort()).toEqual(customers.map((c) => c.email).sort());
  });

  it('adopts the offer it already minted for a guest the limit refused', async () => {
    // The drop mints before it claims, so the refund leaves an orphan offer
    // behind; the refused guest must come back holding it.
    const { run, customers } = await sending(2, { offerDrop: true });
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const first = await runDueBroadcasts(ORIGIN);
    expect(first.runs[0].emailThrottled).toBe(true);
    expect(first.runs[0].finished).toBe(false);

    // Whom the limit refused, from the call rather than from row order.
    const refused = sendEmail.mock.calls[1][0];
    expect(customers.map((c) => c.email)).toContain(refused);

    const db = await testDb();
    expect(await db.select().from(message).where(eq(message.runId, run.id))).toHaveLength(1);
    // Both offers minted; the refused guest's is the orphan.
    const minted = await db.select().from(offer).where(eq(offer.runId, run.id));
    expect(minted).toHaveLength(2);
    const orphan = minted.find(
      (o) => o.customerId === customers.find((c) => c.email === refused)!.id
    );
    expect(orphan).toBeDefined();

    sendEmail.mockResolvedValue({ ok: true, id: 're_2' });
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0].finished).toBe(true);

    const settled = await db.select().from(message).where(eq(message.runId, run.id));
    expect(settled).toHaveLength(2);
    expect(settled.every((r) => r.status === 'sent')).toBe(true);
    expect(settled.map((r) => r.recipient).sort()).toEqual(customers.map((c) => c.email).sort());

    // Adopted, not re-minted.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
    const [mailed] = settled.filter((r) => r.recipient === refused);
    expect(mailed.offerId).toBe(orphan!.id);
  });

  it('records a send that failed on its merits, and still finishes', async () => {
    const { run } = await sending(2);
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, error: 'invalid recipient' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, failed: 1, finished: true });
    const db = await testDb();
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows.map((r) => r.status).sort()).toEqual(['failed', 'sent']);
  });

  it('will not finish a run while a claim is still in flight', async () => {
    // due = 0 is not enough: another drain's claimed rows may still be going out.
    const { rest, broadcast, run, customers } = await sending(2);
    const db = await testDb();
    // Claim both, settle only one: the state a second drain leaves.
    for (const [i, c] of customers.entries()) {
      await makeMessage(
        {
          restaurantId: rest.id,
          customerId: c.id,
          campaignId: broadcast.id,
          runId: run.id,
          recipient: c.email
        },
        { status: i === 0 ? 'sent' : 'pending' }
      );
    }

    const blocked = await runDueBroadcasts(ORIGIN);
    expect(blocked.runs[0]).toMatchObject({ due: 0, finished: false });
    expect((await findRow(campaignRun, run.id)).status).toBe('running');

    // Settle the straggler, and the next tick can close the run.
    await db.update(message).set({ status: 'sent' }).where(eq(message.status, 'pending'));
    const done = await runDueBroadcasts(ORIGIN);
    expect(done.runs[0].finished).toBe(true);
  });

  it('stops mid-batch when the broadcast is cancelled while it sends', async () => {
    // The stop-check fires every STOP_CHECK_EVERY recipients, so the drain's
    // GAP_MS pacing is collapsed to zero.
    unpaced();

    const { rest, broadcast, customers } = await sending(40);
    const { sendEmail } = await emailSpy();
    let calls = 0;
    sendEmail.mockImplementation(async () => {
      if (++calls === 1) await cancelBroadcast(rest.id, broadcast.id);
      return { ok: true, id: `re_${calls}` };
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].stopped).toBe(true);
    expect(tick.runs[0].finished).toBe(false);
    expect(calls).toBeLessThan(customers.length);
  });

  it('does not call a paused broadcast sent when recipients are left', async () => {
    // Unlike a cancel, a pause leaves the run `running`, so the completion
    // CAS could fire with guests unreached.
    unpaced();

    const { rest, broadcast, run } = await sending(40);
    const db = await testDb();
    const { sendEmail } = await emailSpy();
    let calls = 0;
    sendEmail.mockImplementation(async () => {
      if (++calls === 1) {
        await db.execute(sql`update "restaurant" set paused_at = now() where id = ${rest.id}`);
      }
      return { ok: true, id: `re_${calls}` };
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].stopped).toBe(true);
    expect(tick.runs[0].finished).toBe(false);

    expect((await findRow(campaign, broadcast.id)).status).toBe('sending');
    expect((await findRow(campaignRun, run.id)).status).toBe('running');
  });

  it('refuses to drain a paused restaurant', async () => {
    const { rest } = await sending(2);
    const db = await testDb();
    await db.execute(sql`update "restaurant" set paused_at = now() where id = ${rest.id}`);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs).toHaveLength(0);
    expect(await sentTo()).toEqual([]);
  });

  it('starts the run of a sending campaign that has none', async () => {
    // Promoted by this tick, or a crash between promotion and `ensureRun`.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].sent).toBe(1);
    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.campaignId).toBe(broadcast.id);
    expect(run.plannedRecipients).toBe(1);
  });

  it('promotes a scheduled broadcast and drains it in the same tick', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(-0.1) });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.promoted).toBe(1);
    expect(tick.runs[0].sent).toBe(1);
  });
});

describe('a broadcast on both channels', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails and texts each guest once, from one offer', async () => {
    const { run, customers } = await sending(2, { channels: 'both', offerDrop: true });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 2, sentSms: 2, failed: 0, finished: true });
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);

    const db = await testDb();
    // One offer each, cited by both of that guest's rows.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
    for (const c of customers) {
      const mine = rows.filter((r) => r.customerId === c.id);
      expect(mine).toHaveLength(2);
      expect(new Set(mine.map((r) => r.offerId)).size).toBe(1);
    }
  });

  it('addresses the text in E.164 and leads with the restaurant name', async () => {
    // One toll-free number sends for every restaurant, so the brand line is the only sender identification.
    const { rest, customers } = await sending(1, {
      channels: 'both',
      smsBody: 'Two for one tonight.'
    });

    await runDueBroadcasts(ORIGIN);

    const { sendSms } = await smsSpy();
    const [to, sms] = sendSms.mock.calls[0];
    expect(to).toBe(customers[0].phone);
    expect(sms.body.startsWith(rest.name)).toBe(true);
    expect(sms.body).toContain('Two for one tonight.');
    expect(sms.body).toContain('Reply STOP to opt out');
  });

  it('texts the guest who unsubscribed from email but consented to texts', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'both',
      smsBody: 'Come by tonight.'
    });
    const quiet = await makeCustomer(rest.id, consented({ emailOptedOutAt: new Date() }));
    const run = await makeRun(broadcast.id, { plannedRecipients: 1 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 0, sentSms: 1, finished: true });
    expect(await sentTo()).toEqual([]);
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: 'sms', customerId: quiet.id, status: 'sent' });
  });

  it('mails, but does not text, a guest who never consented', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'both',
      smsBody: 'Come by tonight.'
    });
    await makeCustomer(rest.id);
    const run = await makeRun(broadcast.id, { plannedRecipients: 1 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0, finished: true });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);
  });

  it('sends only texts when the broadcast is text-only', async () => {
    const { run } = await sending(2, { channels: 'sms' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 0, sentSms: 2, finished: true });
    expect(await sentTo()).toEqual([]);
    expect((await rowsFor(run.id)).every((r) => r.channel === 'sms')).toBe(true);
  });

  it('sends only email when the broadcast is email-only, whoever consented', async () => {
    const { run } = await sending(2, { channels: 'email' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 2, sentSms: 0, finished: true });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await rowsFor(run.id)).every((r) => r.channel === 'email')).toBe(true);
  });
});

describe('when a text cannot be sent', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('caches an opt-out on 21610 and settles it skipped, not failed', async () => {
    // Skipped keeps it off the retry worklist; the row still has to exist, or the run never drains.
    const { run, customers } = await sending(1, { channels: 'both' });
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'unsubscribed recipient', code: 21610 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0, failedSms: 0, finished: true });
    const [sms] = (await rowsFor(run.id)).filter((r) => r.channel === 'sms');
    expect(sms.status).toBe('skipped');
    expect(sms.error).toContain('21610');

    const db = await testDb();
    const [guest] = await db.select().from(customer).where(eq(customer.id, customers[0].id));
    expect(guest.smsOptedOutAt).toBeInstanceOf(Date);
  });

  it('records a delivery failure as failed, and leaves the email alone', async () => {
    const { run } = await sending(1, { channels: 'both' });
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'is not a valid phone number', code: 21211 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, failedSms: 1, finished: true });
    const rows = await rowsFor(run.id);
    expect(rows.find((r) => r.channel === 'email')?.status).toBe('sent');
    expect(rows.find((r) => r.channel === 'sms')?.status).toBe('failed');
  });

  it('skips a number it cannot dial, and still closes the run', async () => {
    // A recipient with no row is due again every tick; the skipped row is what lets the run drain.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'both',
      smsBody: 'Come by tonight.'
    });
    await makeCustomer(rest.id, consented({ phone: '12345' }));
    const run = await makeRun(broadcast.id, { plannedRecipients: 1 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0, finished: true });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    const [sms] = (await rowsFor(run.id)).filter((r) => r.channel === 'sms');
    expect(sms.status).toBe('skipped');
  });

  it('leaves the run open when the day’s SMS budget runs out, and finishes it later', async () => {
    // The budget is charged before the claim, so a refusal writes nothing.
    const { run, customers } = await sending(1, { channels: 'both' });
    await exhaustRateLimit('sms:global');

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({
      sent: 1,
      sentSms: 0,
      smsBudgetExhausted: true,
      finished: false
    });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);

    await clearRateLimit('sms:global');

    const second = await runDueBroadcasts(ORIGIN);

    expect(second.runs[0]).toMatchObject({ sent: 0, sentSms: 1, finished: true });
    expect(await sentTo()).toHaveLength(1);
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.customerId === customers[0].id)).toHaveLength(2);
  });

  it('mints no offer for a recipient with no open channel', async () => {
    // An offer cited by no message row is a tracked link nobody was told about.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'sms',
      smsBody: 'Tonight only.',
      templateId: template.id
    });
    await makeCustomer(rest.id, consented());
    await makeCustomer(rest.id, consented());
    const run = await makeRun(broadcast.id, { plannedRecipients: 2 });
    await exhaustRateLimit('sms:global');

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({ smsBudgetExhausted: true, finished: false });
    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(0);
    expect(await rowsFor(run.id)).toHaveLength(0);

    await clearRateLimit('sms:global');
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0]).toMatchObject({ sentSms: 2, finished: true });
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  it('does not text at all when Twilio is unconfigured, and mails as normal', async () => {
    // Every preview deployment. The recipients stay due rather than collecting rows nobody can settle.
    const { run } = await sending(1, { channels: 'both' });
    const { isSmsConfigured, sendSms } = await smsSpy();
    isSmsConfigured.mockReturnValue(false);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(sendSms).not.toHaveBeenCalled();
    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0 });
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);
  });
});

describe('a Twilio throttle mid-run', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('returns the held SMS tokens when the email leg hits a rate limit', async () => {
    // The budget is consumed before the offer is minted, and the email leg's
    // 429 breaks out before the SMS leg runs.
    const { run } = await sending(1, { channels: 'both' });
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, rateLimited: true });

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({ emailThrottled: true, stopped: true, finished: false });
    expect(await rowsFor(run.id)).toHaveLength(0);
    for (const count of (await rateLimitCounts('sms:')).values()) expect(count).toBe(0);
  });

  it('releases the claim, refunds the budget, and resumes next tick', async () => {
    // Settling a 429 `failed` would drop the guest from the run for good: the
    // anti-join tests row existence, not status.
    const { run } = await sending(1, { channels: 'both' });
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({
      sent: 1,
      sentSms: 0,
      failedSms: 0,
      smsThrottled: true,
      finished: false
    });
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);
    for (const count of (await rateLimitCounts('sms:')).values()) expect(count).toBe(0);

    sendSms.mockResolvedValue({ ok: true, sid: 'SM_recovered', status: 'queued' });
    const second = await runDueBroadcasts(ORIGIN);

    expect(second.runs[0]).toMatchObject({ sentSms: 1, finished: true });
    expect(await sentTo()).toHaveLength(1);
  });
});

describe('a resumed run', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('works only the channel that is still owed', async () => {
    const { run, customers } = await sending(1, { channels: 'both' });
    await makeMessage(
      {
        restaurantId: customers[0].restaurantId,
        customerId: customers[0].id,
        campaignId: run.campaignId,
        runId: run.id,
        recipient: customers[0].email
      },
      { channel: 'email', status: 'sent', sentAt: new Date() }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 0, sentSms: 1, finished: true });
    expect(await sentTo()).toEqual([]);
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.channel === 'email')).toHaveLength(1);
  });

  it('gives one claim to one sender when two drains reach the same text', async () => {
    // Claim A, claim B, settle A: the interleaving two concurrent drains resolve into.
    const { run, customers } = await sending(1, { channels: 'both' });
    await makeMessage(
      {
        restaurantId: customers[0].restaurantId,
        customerId: customers[0].id,
        campaignId: run.campaignId,
        runId: run.id,
        recipient: customers[0].phone
      },
      { channel: 'sms', status: 'pending' }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0 });
    // A pending row in flight means the run is not finished.
    expect(tick.runs[0].finished).toBe(false);
    const rows = await rowsFor(run.id);
    expect(rows.filter((r) => r.channel === 'sms')).toHaveLength(1);
  });
});

describe('the stale-claim sweep', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** Ages a claim past the sweep window; the sweep measures with SQL now(). */
  async function age(messageId: string, minutes: number) {
    const db = await testDb();
    await db.execute(
      sql`update "message" set created_at = now() - make_interval(mins => ${minutes}) where id = ${messageId}`
    );
  }

  it('settles a broadcast claim its Worker abandoned, letting the run finish', async () => {
    const { rest, broadcast, run, customers } = await sending(1);
    const claim = await makeMessage(
      {
        restaurantId: rest.id,
        customerId: customers[0].id,
        campaignId: broadcast.id,
        runId: run.id,
        recipient: customers[0].email
      },
      { status: 'pending' }
    );
    await age(claim.id, STALE_PENDING_MINUTES + 1);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(1);
    const after = await findRow(message, claim.id);
    expect(after.status).toBe('failed');
    expect(after.error).toBe('abandoned mid-send');
    // ...and with nothing left in flight, the run closes.
    expect(tick.runs[0].finished).toBe(true);
  });

  it('settles an abandoned reminder too, which belongs to no run at all', async () => {
    // The sequence tests whether a row exists, so a stuck `pending` reminder
    // would silently cost the guest that stage.
    const { rest, welcome, cust, off } = await makeWelcomedOffer();
    const claim = await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: welcome.id,
        offerId: off.id,
        recipient: cust.email
      },
      { kind: 'reminder', status: 'pending' }
    );
    await age(claim.id, STALE_PENDING_MINUTES + 1);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(1);
    expect((await findRow(message, claim.id)).status).toBe('failed');
  });

  it('leaves a claim that is merely still in flight alone', async () => {
    const { rest, broadcast, run, customers } = await sending(1);
    const db = await testDb();
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: customers[0].id,
        campaignId: broadcast.id,
        runId: run.id,
        recipient: customers[0].email
      },
      { status: 'pending' }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(0);
    const [row] = await db.select().from(message);
    expect(row.status).toBe('pending');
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
    expect((await findRow(campaign, due.id)).status).toBe('sending');
    expect((await findRow(campaign, later.id)).status).toBe('scheduled');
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
    // NULLS FIRST: Postgres sorts NULLs last in ASC by default.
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
