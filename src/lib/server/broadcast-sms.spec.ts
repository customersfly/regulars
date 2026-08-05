import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeTemplate
} from '../../tests/support/seed';
import { runDueBroadcasts } from './broadcast-drain';
import {
  countRecipients,
  getBroadcast,
  listBroadcasts,
  retireUndeliveredOffers,
  sendTestBroadcast
} from './broadcasts';
import { customer, message, offer } from './db/schema';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../tests/support/providers')).smsMock()
);

/**
 * Broadcasts that text as well as mail.
 *
 * PGlite runs one statement at a time, so nothing here is a real race — every
 * "two things at once" scenario is written as the exact interleaving it would
 * resolve into, which is what the rest of the drain's specs do and for the same
 * reason.
 *
 * The property under test throughout is that the two channels are independent
 * claims over one offer: a guest reachable on both gets one code delivered
 * twice, a guest reachable on one gets it once, and whatever happens to one
 * channel leaves the other's row alone.
 */

const ORIGIN = 'https://test.local';

/** A guest who ticked the box for texts. */
function consented(over: Record<string, unknown> = {}) {
  return { smsConsentAt: new Date(), ...over };
}

/**
 * A broadcast in flight on the given channels, with `count` guests who consented
 * to both.
 */
async function sending(
  count: number,
  opts: { channels?: string; offerDrop?: boolean; smsBody?: string } = {}
) {
  const rest = await makeRestaurant();
  const template = opts.offerDrop ? await makeTemplate(rest.id) : null;
  const broadcast = await makeBroadcast(rest.id, {
    status: 'sending',
    channels: opts.channels ?? 'both',
    smsBody: opts.smsBody ?? 'Half price wings tonight.',
    templateId: template?.id ?? null
  });
  const customers = [];
  for (let i = 0; i < count; i++) customers.push(await makeCustomer(rest.id, consented()));
  const run = await makeRun(broadcast.id, { plannedRecipients: count });
  return { rest, broadcast, run, customers, template };
}

async function rowsFor(runId: string) {
  const db = await testDb();
  return db.select().from(message).where(eq(message.runId, runId));
}

/** Parks a rate-limit key above any cap, so the next charge is refused. */
async function exhaust(key: string) {
  const db = await testDb();
  await db.execute(
    sql`insert into rate_limit (key, window_start, count) values (${key}, now(), 100000)`
  );
}

describe('a broadcast on both channels', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails and texts each guest once, from one offer', async () => {
    const { run, customers } = await sending(2, { offerDrop: true });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 2, sentSms: 2, failed: 0, finished: true });
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);

    const db = await testDb();
    // One offer each, cited by both of that guest's rows. Two codes for one
    // send would be two redemptions.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
    for (const c of customers) {
      const mine = rows.filter((r) => r.customerId === c.id);
      expect(mine).toHaveLength(2);
      expect(new Set(mine.map((r) => r.offerId)).size).toBe(1);
    }
  });

  it('addresses the text in E.164 and leads with the restaurant name', async () => {
    // One toll-free number sends for every restaurant, so the brand line is the
    // only sender identification the guest gets.
    const { rest, customers } = await sending(1, { smsBody: 'Two for one tonight.' });

    await runDueBroadcasts(ORIGIN);

    const { sendSms } = await smsSpy();
    const [to, sms] = sendSms.mock.calls[0];
    expect(to).toBe(customers[0].phone);
    expect(sms.body.startsWith(rest.name)).toBe(true);
    expect(sms.body).toContain('Two for one tonight.');
    expect(sms.body).toContain('Reply STOP to opt out');
  });

  it('texts the guest who unsubscribed from email but consented to texts', async () => {
    // The audience widening, and the reason it is an OR: an unconditional
    // "email not opted out" made this guest invisible to a send they had every
    // right to receive.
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
    // SMS is opt-in and email is opt-out; the two eligibility rules are
    // deliberately asymmetric and both apply per guest.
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
    // Skipped keeps it off the admin retry worklist, which lists failures. A
    // one-click re-send to somebody who replied STOP is a compliance bug, not a
    // convenience — and the row still has to exist, or the run never drains.
    const { run, customers } = await sending(1);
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
    const { run } = await sending(1);
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'is not a valid phone number', code: 21211 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, failedSms: 1, finished: true });
    const rows = await rowsFor(run.id);
    expect(rows.find((r) => r.channel === 'email')?.status).toBe('sent');
    expect(rows.find((r) => r.channel === 'sms')?.status).toBe('failed');
  });

  it('skips a number it cannot dial, and still closes the run', async () => {
    // A recipient with no row for a channel is due again every tick, so a
    // number predating the signup form's E.164 validation would hold the run
    // open forever. The skipped row is what lets it drain.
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
    // The refund-free rate limit: the budget is charged before the claim, so a
    // refusal writes nothing and the recipient is simply still owed their text.
    // Written as the interleaving it would be in production — pass one under an
    // exhausted ceiling, pass two after the window resets.
    const { run, customers } = await sending(1);
    await exhaust('sms:global');

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({
      sent: 1,
      sentSms: 0,
      smsBudgetExhausted: true,
      finished: false
    });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    // No claim was written, which is the whole point: nothing to unwind.
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);

    const db = await testDb();
    await db.execute(sql`delete from rate_limit where key = 'sms:global'`);

    const second = await runDueBroadcasts(ORIGIN);

    expect(second.runs[0]).toMatchObject({ sent: 0, sentSms: 1, finished: true });
    // ...and the guest was not mailed twice on the way through.
    expect(await sentTo()).toHaveLength(1);
    const rows = await rowsFor(run.id);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.customerId === customers[0].id)).toHaveLength(2);
  });

  it('mints no offer for a recipient with no open channel', async () => {
    // The budget refusal flips wantsSms off for the rest of the pass; on a
    // text-only run that leaves recipients with no channel at all, and minting
    // for them would create a live offer cited by no message row — one that
    // blocks the guest from other offer drops, that only a cancel retires, and
    // that a date-keyed run can be closed at midnight never having delivered.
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
    await exhaust('sms:global');

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({ smsBudgetExhausted: true, finished: false });
    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(0);
    expect(await rowsFor(run.id)).toHaveLength(0);

    // The window resets; the recipients were still due, so the run finishes
    // and the offers exist exactly when their messages do.
    await db.execute(sql`delete from rate_limit where key = 'sms:global'`);
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0]).toMatchObject({ sentSms: 2, finished: true });
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  it('does not text at all when Twilio is unconfigured, and mails as normal', async () => {
    // Every preview deployment. The recipients stay due rather than collecting
    // rows nobody can settle, and no spend budget is charged proving it.
    const { run } = await sending(1);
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
    // The budget is consumed at the top of the iteration, before the offer is
    // minted; the email leg's 429 breaks out of the batch before the SMS leg
    // ever runs. The refund lives in a single `finally` precisely because
    // this exit — and the throw path beside it — shipped without their inline
    // refunds.
    const { run } = await sending(1);
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, rateLimited: true });

    const first = await runDueBroadcasts(ORIGIN);

    expect(first.runs[0]).toMatchObject({ rateLimited: true, stopped: true, finished: false });
    // Neither leg wrote a row — the recipient is still fully due...
    expect(await rowsFor(run.id)).toHaveLength(0);
    // ...and neither spend token stayed burned.
    const db = await testDb();
    const counts = await db.execute<{ key: string; count: number }>(
      sql`select key, count from rate_limit where key like 'sms:%'`
    );
    for (const row of counts.rows) expect(Number(row.count)).toBe(0);
  });

  it('releases the claim, refunds the budget, and resumes next tick', async () => {
    // A request-level 429 is transient: nothing was sent, nothing was billed.
    // Settling it `failed` would drop the guest from the run for good, because
    // the anti-join tests row existence rather than status — the same reason
    // the email leg refunds a Resend 429. Written as the interleaving it would
    // be in production: one throttled tick, then one that succeeds.
    const { run } = await sending(1);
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
      smsRateLimited: true,
      finished: false
    });
    // The claim went back, so the guest is still owed their text...
    expect((await rowsFor(run.id)).map((r) => r.channel)).toEqual(['email']);
    // ...and the budget tokens went back with it: nothing was sent on them.
    const db = await testDb();
    const counts = await db.execute<{ key: string; count: number }>(
      sql`select key, count from rate_limit where key like 'sms:%'`
    );
    for (const row of counts.rows) expect(Number(row.count)).toBe(0);

    sendSms.mockResolvedValue({ ok: true, sid: 'SM_recovered', status: 'queued' });
    const second = await runDueBroadcasts(ORIGIN);

    expect(second.runs[0]).toMatchObject({ sentSms: 1, finished: true });
    expect(await sentTo()).toHaveLength(1);
  });
});

describe('retiring a run with skipped texts', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('expires a skipped-only offer when the run completes normally', async () => {
    // The skipped row is exactly what lets the run drain without delivering,
    // so completion is the moment the offer becomes permanently undelivered.
    // Without cleanup here the guest holds a live code they were never told
    // about, and the live-offer anti-join blocks them from every future offer
    // drop until it lapses — cancellation was the only path that cleaned up.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'sms',
      smsBody: 'Tonight only.',
      templateId: template.id
    });
    const undialable = await makeCustomer(rest.id, consented({ phone: '12345' }));
    const reachable = await makeCustomer(rest.id, consented());
    const run = await makeRun(broadcast.id, { plannedRecipients: 2 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sentSms: 1, finished: true });
    const db = await testDb();
    const offers = await db.select().from(offer).where(eq(offer.runId, run.id));
    const byCustomer = new Map(offers.map((o) => [o.customerId, o]));
    // The guest who was texted keeps their live code...
    expect(byCustomer.get(reachable.id)!.expiresAt > new Date()).toBe(true);
    // ...and the guest who could not be reached is freed of theirs.
    expect(byCustomer.get(undialable.id)!.expiresAt <= new Date()).toBe(true);
  });

  it('leaves a failed-only offer alive on a completed run — it is still retryable', async () => {
    // The deliberate asymmetry with the cancel path: a failed send on a live
    // campaign sits on the admin retry worklist, and expiring its offer would
    // grey the one button that can still deliver it. Only a cancel withdraws
    // that promise.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'sms',
      smsBody: 'Tonight only.',
      templateId: template.id
    });
    await makeCustomer(rest.id, consented());
    const run = await makeRun(broadcast.id, { plannedRecipients: 1 });
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'carrier rejected', code: 30007 });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ failedSms: 1, finished: true });
    const db = await testDb();
    const [minted] = await db.select().from(offer).where(eq(offer.runId, run.id));
    expect(minted.expiresAt > new Date()).toBe(true);
  });

  it('cancel-path retirement also treats a skipped citation as undelivered', async () => {
    // A run cancelled mid-flight never reaches the completion cleanup, so the
    // cancel path has to know the same thing: a skipped text is a send that
    // never happened, and its offer must not be spared as if delivered. Seeded
    // directly — a completed run would already have been cleaned by
    // `retireSkippedOnlyOffers`.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      channels: 'sms',
      smsBody: 'Tonight only.',
      templateId: template.id
    });
    const guest = await makeCustomer(rest.id, consented({ phone: '12345' }));
    const run = await makeRun(broadcast.id, { plannedRecipients: 1 });
    const minted = await makeOffer(
      { restaurantId: rest.id, customerId: guest.id, campaignId: broadcast.id, runId: run.id },
      { expiresAt: new Date(Date.now() + 14 * 86_400_000) }
    );
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: guest.id,
        campaignId: broadcast.id,
        offerId: minted.id,
        runId: run.id,
        recipient: guest.phone
      },
      { channel: 'sms', status: 'skipped', error: 'unusable phone number' }
    );

    const counts = await retireUndeliveredOffers(run.id);

    expect(counts).toEqual({ deleted: 0, expired: 1 });
    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.runId, run.id));
    expect(after.expiresAt <= new Date()).toBe(true);
  });
});

describe('a resumed run', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('works only the channel that is still owed', async () => {
    // The per-channel anti-join. A guest whose email went out yesterday and
    // whose text did not must come back for the text — and must not be mailed
    // a second time on the way.
    const { run, customers } = await sending(1);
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
    // Claim A, claim B, settle A — the interleaving two concurrent drains
    // resolve into. The partial unique index on (run, customer, channel) is the
    // arbiter, and it is per channel, so the email claim does not stand in for
    // the text's.
    const { run, customers } = await sending(1);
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

    // The other sender holds the text; this drain mails and leaves it alone.
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(tick.runs[0]).toMatchObject({ sent: 1, sentSms: 0 });
    // A pending row in flight also means the run is not finished.
    expect(tick.runs[0].finished).toBe(false);
    const rows = await rowsFor(run.id);
    expect(rows.filter((r) => r.channel === 'sms')).toHaveLength(1);
  });
});

describe('progress on a both-channel run', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('keeps counting recipients whose texts are still owed after every email went', async () => {
    // `worked` marks a recipient on any settled row, so once the emails all
    // land it equals the planned total — and the page would read 100% and
    // hide its countdown while the texts sleep on an exhausted budget,
    // possibly into tomorrow. `remaining` is counted by the drain's own due
    // rule, so it keeps saying two guests are owed until the texts actually
    // go.
    const { rest, broadcast } = await sending(2);
    await exhaust('sms:global');

    await runDueBroadcasts(ORIGIN);

    const before = await getBroadcast(rest.id, broadcast.id);
    expect(before?.progress.worked).toBe(2);
    expect(before?.run?.plannedRecipients).toBe(2);
    // The honest countdown: both guests are still owed their text.
    expect(before?.progress.remaining).toBe(2);
    // The campaigns list must say the same thing — two screens disagreeing
    // about the same run is the failure the countdown exists to end.
    const [listed] = await listBroadcasts(rest.id);
    expect(listed.progress.remaining).toBe(2);

    const db = await testDb();
    await db.execute(sql`delete from rate_limit where key = 'sms:global'`);
    await runDueBroadcasts(ORIGIN);

    const after = await getBroadcast(rest.id, broadcast.id);
    // The run closed, so the page shows the sent state, not a countdown.
    expect(after?.status).toBe('sent');
    expect(after?.progress.remaining).toBeNull();
  });
});

describe('the test send', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('refuses a text-only broadcast — there is no email to test', async () => {
    // The editor hides the card for this case; refusing here is what makes a
    // crafted post get the same answer instead of "[Test] " built from the
    // hidden, possibly empty subject and body.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      channels: 'sms',
      smsBody: 'Tonight only.',
      subject: '',
      body: ''
    });

    expect(await sendTestBroadcast(rest.id, broadcast.id, 'owner@example.test', ORIGIN)).toBe(
      false
    );
    expect(await sentTo()).toEqual([]);
  });

  it('still tests the email half of a both-channel broadcast', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      channels: 'both',
      smsBody: 'Tonight only.'
    });

    expect(await sendTestBroadcast(rest.id, broadcast.id, 'owner@example.test', ORIGIN)).toBe(
      true
    );
    expect(await sentTo()).toEqual(['owner@example.test']);
  });
});

describe('the audience', () => {
  beforeEach(resetDb);

  it('counts a guest once however many channels reach them', async () => {
    // The denominator is recipients, not messages: counting rows would let a
    // 'both' broadcast report progress past its own total.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, consented());
    await makeCustomer(rest.id, consented());

    expect(await countRecipients(rest.id, { channels: 'both' })).toBe(2);
  });

  it('counts nobody who is unreachable on every channel the send uses', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() });

    expect(await countRecipients(rest.id, { channels: 'email' })).toBe(0);
    expect(await countRecipients(rest.id, { channels: 'both' })).toBe(0);
    expect(await countRecipients(rest.id, { channels: 'sms' })).toBe(0);
  });

  it('counts an email-unsubscribed guest for a send that texts', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, consented({ emailOptedOutAt: new Date() }));

    expect(await countRecipients(rest.id, { channels: 'email' })).toBe(0);
    expect(await countRecipients(rest.id, { channels: 'both' })).toBe(1);
  });

  it('counts a consented guest whose STOP we have cached as unreachable by text', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, consented({ smsOptedOutAt: new Date() }));

    expect(await countRecipients(rest.id, { channels: 'sms' })).toBe(0);
    // ...but still perfectly reachable by email, which is a separate opt-out.
    expect(await countRecipients(rest.id, { channels: 'both' })).toBe(1);
  });
});
