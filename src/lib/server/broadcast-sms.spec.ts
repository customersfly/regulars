import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeRestaurant,
  makeRun,
  makeTemplate
} from '../../tests/support/seed';
import { runDueBroadcasts } from './broadcast-drain';
import { countRecipients } from './broadcasts';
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
