import { eq, sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { ago, ahead, DAY, MINUTE, ORIGIN } from '../../tests/support/clock';
import { findRow, messagesFor, rewind } from '../../tests/support/db';
import { EMAIL_THROTTLED, lastSms, SMS_THROTTLED } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit, rateLimitCounts } from '../../tests/support/rate-limit';
import { makeBroadcastInFlight } from '../../tests/support/scenes';
import {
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
import { test } from '../../tests/support/test';
import { runDueBroadcasts, STALE_PENDING_MINUTES } from './broadcast-drain';
import {
  cancelBroadcast,
  countRecipients,
  deleteBroadcast,
  deleteTemplate,
  ensureRun,
  getBroadcast,
  listBroadcasts,
  saveBroadcast,
  sendTestBroadcast,
  SENDS_PER_DAY,
  startBroadcast
} from './broadcasts';
import { campaign, campaignRun, message, offer, offerItem, offerTemplate } from './db/schema';
import { consumeRateLimit } from './rate-limit';

/**
 * One-time campaigns: authoring, the offer library, starting and stopping, and
 * the minute drain that sends them. Which guest is sent on which channel is
 * eligibility.spec's; what a provider's answer means, delivery.spec's.
 */

const CONSENTED = { smsConsentAt: new Date() };
const tick = () => runDueBroadcasts(ORIGIN);

/** The one drained run of a tick. */
async function drainOnce(opts: Parameters<typeof runDueBroadcasts>[2] = {}) {
  const { runs } = await runDueBroadcasts(ORIGIN, new Date(), opts);
  expect(runs).toHaveLength(1);
  return runs[0];
}

describe('countRecipients', () => {
  test('counts each guest once, if they are reachable on a channel the send uses', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id); // email only: texting is opt-in
    await makeCustomer(rest.id, CONSENTED); // both
    await makeCustomer(rest.id, { ...CONSENTED, emailOptedOutAt: new Date() }); // texts only
    await makeCustomer(rest.id, { ...CONSENTED, smsOptedOutAt: new Date() }); // a cached STOP: email only
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() }); // neither

    expect(await countRecipients(rest.id, { channels: 'email' })).toBe(3);
    expect(await countRecipients(rest.id, { channels: 'sms' })).toBe(2);
    // Recipients, not messages.
    expect(await countRecipients(rest.id, { channels: 'both' })).toBe(4);
  });

  test('freezes the audience at a moment, so mid-drain signups do not join', async ({
    db: _db
  }) => {
    // Otherwise the run has no terminating set and the progress bar keeps chasing.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { createdAt: ago(2 * DAY) });
    await makeCustomer(rest.id, { createdAt: ahead(DAY) });

    expect(await countRecipients(rest.id)).toBe(2);
    expect(await countRecipients(rest.id, { before: new Date() })).toBe(1);
  });

  test('counts a guest already holding an offer: nothing about offers narrows it', async ({
    db: _db
  }) => {
    // Offers never expire, so skipping holders would exclude them for good.
    // The run's message claim is the dedup.
    const { rest } = await makeWelcomedOffer();
    await makeCustomer(rest.id);

    expect(await countRecipients(rest.id)).toBe(2);
  });
});

describe('authoring', () => {
  const input = {
    name: 'Tuesday',
    channels: 'email' as const,
    smsBody: '',
    subject: 'Come in',
    body: 'We miss you.',
    templateId: null
  };

  test('creates a draft and then edits it in place', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const created = await saveBroadcast(rest.id, input);
    const id = created.ok ? created.id : '';

    expect(await saveBroadcast(rest.id, { ...input, subject: 'Changed' }, id)).toEqual({
      ok: true,
      id
    });
    expect((await findRow(campaign, id)).subject).toBe('Changed');
  });

  test('refuses to edit a broadcast going out or gone, or to attach another’s template', async ({
    db: _db
  }) => {
    // The ledger cites a sent campaign's copy.
    const rest = await makeRestaurant();
    const refused = { ok: false, reason: 'not-editable' };
    for (const status of ['sending', 'sent']) {
      const broadcast = await makeBroadcast(rest.id, { status });
      expect(await saveBroadcast(rest.id, input, broadcast.id)).toEqual(refused);
    }
    const stolen = await makeTemplate((await makeRestaurant()).id);
    expect(await saveBroadcast(rest.id, { ...input, templateId: stolen.id })).toEqual(refused);
  });

  test('deletes a draft, and nothing sent or another restaurant’s', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const theirs = await makeBroadcast((await makeRestaurant()).id);
    const sent = await makeBroadcast(rest.id, { status: 'sent' });

    expect(await deleteBroadcast(rest.id, theirs.id)).toBe(false);
    expect(await deleteBroadcast(rest.id, sent.id)).toBe(false);
    expect(await deleteBroadcast(rest.id, (await makeBroadcast(rest.id)).id)).toBe(true);
  });

  test('deletes a library offer nothing has used, and no other', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const theirs = await makeTemplate((await makeRestaurant()).id);
    const built = await makeTemplate(rest.id);
    await makeBroadcast(rest.id, { templateId: built.id });

    expect(await deleteTemplate(rest.id, theirs.id)).toBe(false);
    expect(await deleteTemplate(rest.id, built.id)).toBe(false);
    expect(await deleteTemplate(rest.id, (await makeTemplate(rest.id)).id)).toBe(true);
  });
});

describe('ensureRun', () => {
  test('creates one live run, hands the same one to a second call, and a new one after', async ({
    db
  }) => {
    // The drain calls it every tick to self-heal a runless `sending` campaign.
    const broadcast = await makeBroadcast((await makeRestaurant()).id, { status: 'sending' });

    const first = await ensureRun(broadcast.id, 42);
    const second = await ensureRun(broadcast.id, 99);

    expect(second.id).toBe(first.id);
    expect(await db.select().from(campaignRun)).toMatchObject([
      { status: 'running', plannedRecipients: 42 }
    ]);

    await db.update(campaignRun).set({ status: 'done' }).where(eq(campaignRun.id, first.id));
    expect((await ensureRun(broadcast.id, 5)).id).not.toBe(first.id);
  });
});

describe('startBroadcast', () => {
  /** A draft with an audience of one. */
  async function ready(over: Parameters<typeof makeRestaurant>[0] = {}) {
    const rest = await makeRestaurant(over);
    await makeCustomer(rest.id);
    return { rest, broadcast: await makeBroadcast(rest.id) };
  }

  const allowanceLeft = async (restaurantId: string) => {
    let left = 0;
    while (await consumeRateLimit(`broadcast:${restaurantId}:send`, SENDS_PER_DAY, 86_400)) left++;
    return left;
  };

  test('sends now: the campaign starts sending with a run sized to the whole list', async ({
    db
  }) => {
    // An offer drop plans for guests already holding an offer too: offers never expire.
    const { rest } = await makeWelcomedOffer();
    await makeCustomer(rest.id);
    const drop = await makeBroadcast(rest.id, { templateId: (await makeTemplate(rest.id)).id });

    expect(await startBroadcast(rest.id, drop.id)).toEqual({ ok: true, scheduled: false });
    expect((await findRow(campaign, drop.id)).status).toBe('sending');
    expect(await db.select().from(campaignRun)).toMatchObject([{ plannedRecipients: 2 }]);
  });

  test('schedules for later without starting a run, but never for the past', async ({ db }) => {
    const { rest, broadcast } = await ready();
    const when = ahead(DAY);

    expect(await startBroadcast(rest.id, broadcast.id, when)).toEqual({
      ok: true,
      scheduled: true
    });
    expect(await findRow(campaign, broadcast.id)).toMatchObject({
      status: 'scheduled',
      scheduledFor: when
    });
    expect(await db.select().from(campaignRun)).toEqual([]);

    // A past time would be promoted by the next tick, turning "Schedule" into "Send now".
    const { rest: other, broadcast: past } = await ready();
    expect(await startBroadcast(other.id, past.id, ago(DAY))).toEqual({
      ok: false,
      reason: 'past-schedule'
    });
    expect((await findRow(campaign, past.id)).status).toBe('draft');
  });

  test('charges a start once, however often its time is moved', async ({ db: _db }) => {
    const { rest, broadcast } = await ready();

    await startBroadcast(rest.id, broadcast.id, ahead(DAY));
    await startBroadcast(rest.id, broadcast.id, ahead(2 * DAY));
    expect(await startBroadcast(rest.id, broadcast.id)).toEqual({ ok: true, scheduled: false });

    expect(await allowanceLeft(rest.id)).toBe(SENDS_PER_DAY - 1);
  });

  test('lets only one of two submissions at once start it, and spend an allowance', async ({
    db
  }) => {
    // Both read a draft before either writes; the compare-and-set on the status
    // decides, and the loser hands back the allowance it took.
    const { rest, broadcast } = await ready();

    const results = await Promise.all([
      startBroadcast(rest.id, broadcast.id),
      startBroadcast(rest.id, broadcast.id)
    ]);

    expect(results).toContainEqual({ ok: true, scheduled: false });
    expect(results).toContainEqual({ ok: false, reason: 'not-startable' });
    expect(await db.select().from(campaignRun)).toHaveLength(1);
    expect(await allowanceLeft(rest.id)).toBe(SENDS_PER_DAY - 1);
  });

  test('leaves the broadcast a draft when the day’s starts are spent', async ({ db }) => {
    const { rest, broadcast } = await ready();
    await allowanceLeft(rest.id);

    expect(await startBroadcast(rest.id, broadcast.id)).toEqual({
      ok: false,
      reason: 'rate-limited'
    });
    expect(await findRow(campaign, broadcast.id)).toMatchObject({
      status: 'draft',
      scheduledFor: null
    });
    expect(await db.select().from(campaignRun)).toEqual([]);
  });

  test.for([
    ['paused', { pausedAt: new Date() }],
    ['demo', { isDemo: true }]
  ] as const)(
    'refuses to start from a %s restaurant, and says so',
    async ([reason, over], { db: _db }) => {
      const { rest, broadcast } = await ready(over);

      expect(await startBroadcast(rest.id, broadcast.id)).toEqual({ ok: false, reason });
      expect((await findRow(campaign, broadcast.id)).status).toBe('draft');
    }
  );

  test('refuses when there is nobody to send to, or the broadcast is another’s', async ({
    db: _db
  }) => {
    const empty = await makeRestaurant();
    expect(await startBroadcast(empty.id, (await makeBroadcast(empty.id)).id)).toEqual({
      ok: false,
      reason: 'no-recipients'
    });

    const { broadcast } = await ready();
    expect(await startBroadcast(empty.id, broadcast.id)).toEqual({
      ok: false,
      reason: 'not-startable'
    });
  });
});

describe('cancelBroadcast', () => {
  test('stops the campaign and its live run together, and leaves its offers as minted', async ({
    db: _db
  }) => {
    // An offer never expires and blocks nothing, so a stranded one costs the guest nothing.
    const { rest, broadcast, run, customers } = await makeBroadcastInFlight({
      n: 1,
      offerDrop: true
    });
    const { items: _gifts, ...minted } = await makeOffer({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id
    });

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    expect((await findRow(campaign, broadcast.id)).status).toBe('cancelled');
    const after = await findRow(campaignRun, run.id);
    expect(after.status).toBe('cancelled');
    expect(after.finishedAt).toBeInstanceOf(Date);
    expect(await findRow(offer, minted.id)).toEqual(minted);
  });

  test('cancels a schedule that has not started, but not a broadcast that finished', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    const scheduled = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: ahead(DAY)
    });
    const sent = await makeBroadcast(rest.id, { status: 'sent' });

    expect(await cancelBroadcast(rest.id, scheduled.id)).toBe(true);
    expect(await cancelBroadcast(rest.id, sent.id)).toBe(false);
  });
});

/** The campaigns tab's first page. */
const FIRST_PAGE = { page: 1, perPage: 25, offset: 0 };

describe('progress', () => {
  test('keeps counting recipients whose texts are still owed after every email went', async ({
    email: _email
  }) => {
    // `worked` reaches the planned total once the emails land; `remaining` is
    // counted by the drain's own due rule.
    const { rest, broadcast } = await makeBroadcastInFlight({ n: 2, channels: 'both' });
    await exhaustRateLimit('sms:global');
    await tick();

    const during = await getBroadcast(rest.id, broadcast.id);
    expect(during?.progress).toMatchObject({ worked: 2, remaining: 2 });
    // The campaigns list draws no bar, so it does not pay for the count.
    const listed = await listBroadcasts(rest.id, FIRST_PAGE);
    expect(listed.rows[0].progress).toMatchObject({ worked: 2, remaining: null });

    await clearRateLimit('sms:global');
    await tick();

    const after = await getBroadcast(rest.id, broadcast.id);
    expect(after).toMatchObject({ status: 'sent', progress: { remaining: null } });
  });
});

describe('the test send', () => {
  test.for([
    ['refuses to test a text-only broadcast, which has no email', 'sms', false],
    ['tests the email half of a both-channel broadcast', 'both', true]
  ] as const)('%s', async ([, channels, sends], { email }) => {
    // The editor hides the card for a text-only one; a crafted post gets the same answer.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { channels, smsBody: 'Tonight only.' });

    expect(await sendTestBroadcast(rest.id, broadcast.id, 'owner@example.test', ORIGIN)).toBe(
      sends
    );
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual(
      sends ? ['owner@example.test'] : []
    );
    // Not ledgered: the ledger is guest delivery history.
    expect(await messagesFor({ restaurantId: rest.id })).toEqual([]);
  });
});

describe('the drain', () => {
  test('mails everyone once, issues their offers, and finishes the run and the campaign', async ({
    email
  }) => {
    const { broadcast, run, customers } = await makeBroadcastInFlight({ n: 3, offerDrop: true });

    expect(await drainOnce()).toMatchObject({ due: 3, sent: 3, failed: 0, finished: true });

    expect(email.sendEmail.mock.calls.map(([to]) => to).sort()).toEqual(
      customers.map((c) => c.email).sort()
    );
    // One ledger row and one offer per guest, each tied to this run.
    const rows = await messagesFor({ runId: run.id });
    expect(rows.map((r) => r.status)).toEqual(['sent', 'sent', 'sent']);
    expect(new Set(rows.map((r) => r.offerId)).size).toBe(3);
    expect(await findRow(campaignRun, run.id)).toMatchObject({ status: 'done' });
    const after = await findRow(campaign, broadcast.id);
    expect(after.status).toBe('sent');
    expect(after.sentAt).toBeInstanceOf(Date);
  });

  test('sends an announcement without minting offers', async ({ db }) => {
    const { run } = await makeBroadcastInFlight({ n: 2 });

    await tick();

    expect(await db.select().from(offer)).toEqual([]);
    expect((await messagesFor({ runId: run.id })).map((r) => r.offerId)).toEqual([null, null]);
  });

  test('puts the guest’s own link in the mail and snapshots the gift onto their offer', async ({
    db,
    email
  }) => {
    // Snapshotted, so a retry re-renders the same promise however the template changes.
    const { template } = await makeBroadcastInFlight({ n: 1, offerDrop: true });
    await db
      .update(offerTemplate)
      .set({ promoCode: 'WINGS50', orderingUrl: 'https://order.example/items/wings' })
      .where(eq(offerTemplate.id, template!.id));

    await tick();

    const [issued] = await db.select().from(offer);
    const [, mail] = email.sendEmail.mock.calls[0];
    expect(mail.html).toContain(`${ORIGIN}/go/${issued.token}`);
    expect(mail.html).toContain('WINGS50');
    expect(await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id))).toMatchObject(
      [{ promoCode: 'WINGS50', orderingUrl: 'https://order.example/items/wings' }]
    );
  });

  test('leaves out a guest who signed up after the run started', async ({ email }) => {
    // The audience is frozen at the run's start, or the run can never finish.
    const { rest, customers } = await makeBroadcastInFlight({ n: 1 });
    await makeCustomer(rest.id, { createdAt: ahead(DAY) });

    await tick();

    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual([customers[0].email]);
  });

  test('reaches only what the run still owes, channel by channel', async ({ email, sms }) => {
    // The anti-join is what makes the batch advance each tick, per channel.
    const { rest, broadcast, run, customers } = await makeBroadcastInFlight({
      n: 2,
      channels: 'both'
    });
    await makeMessage({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id,
      recipient: customers[0].email
    });

    expect(await drainOnce()).toMatchObject({ due: 2, sent: 1, sentSms: 2, finished: true });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual([customers[1].email]);
    expect(sms.sendSms).toHaveBeenCalledTimes(2);
  });

  test('reaches a guest already holding another offer, and mints them this run’s own', async ({
    db
  }) => {
    // `offer_customer_active_uq` keys on `coalesce(run_id, campaign_id)`, so the
    // welcome offer and this run's coexist.
    const { rest, run, customers } = await makeBroadcastInFlight({ n: 1, offerDrop: true });
    const { campaign: welcome } = await makeWelcome(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: customers[0].id, campaignId: welcome.id });

    expect(await drainOnce()).toMatchObject({ sent: 1, finished: true });
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(1);
  });

  test('adopts the run’s own offer an earlier tick minted', async ({ db }) => {
    // A re-mint would collide with `offer_customer_active_uq`.
    const { rest, broadcast, run, customers } = await makeBroadcastInFlight({
      n: 2,
      offerDrop: true
    });
    const earlier = await makeOffer({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id
    });

    expect(await drainOnce()).toMatchObject({ sent: 2, errors: 0, finished: true });
    expect(await messagesFor({ customerId: customers[0].id })).toMatchObject([
      { status: 'sent', offerId: earlier.id }
    ]);
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  test('gives a throttled claim back, and next tick adopts the offer it already minted', async ({
    db,
    email
  }) => {
    // Regression, 99c88c12: the drop mints before it claims, so the refused
    // guest's offer is an orphan they must come back holding. Settled `failed`
    // instead, they would be dropped for good: the anti-join tests existence.
    const { run } = await makeBroadcastInFlight({ n: 2, offerDrop: true });
    email.sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce(EMAIL_THROTTLED);

    expect(await drainOnce()).toMatchObject({ emailThrottled: true, finished: false });
    const refused = email.sendEmail.mock.calls[1][0];
    expect(await messagesFor({ runId: run.id })).toHaveLength(1);
    const minted = await db.select().from(offer).where(eq(offer.runId, run.id));
    expect(minted).toHaveLength(2);

    expect(await drainOnce()).toMatchObject({ finished: true });
    const rows = await messagesFor({ runId: run.id });
    expect(rows.map((r) => r.status)).toEqual(['sent', 'sent']);
    const orphan = minted.find((o) => o.customerId !== rows[0].customerId);
    expect(rows.find((r) => r.recipient === refused)?.offerId).toBe(orphan?.id);
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  test('tells an adopted offer’s guest what the offer holds, not what the template says now', async ({
    db,
    email
  }) => {
    // The owner rewords the offer between the pass that minted and the pass that
    // sends. The offer page shows the snapshot, so the message must too.
    const { template } = await makeBroadcastInFlight({ n: 1, offerDrop: true });
    email.sendEmail.mockResolvedValueOnce(EMAIL_THROTTLED);
    await drainOnce();
    await db
      .update(offerTemplate)
      .set({ description: 'A free dessert', promoCode: 'SWEET' })
      .where(eq(offerTemplate.id, template!.id));

    expect(await drainOnce()).toMatchObject({ sent: 1, finished: true });
    const [, sent] = email.sendEmail.mock.calls[1];
    expect(sent.html).toContain(template!.description);
    expect(sent.html).not.toContain('A free dessert');
    expect(sent.html).not.toContain('SWEET');
  });

  test('records a send that failed on its merits, and still finishes', async ({ email }) => {
    const { run } = await makeBroadcastInFlight({ n: 2 });
    email.sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, error: 'invalid recipient' });

    expect(await drainOnce()).toMatchObject({ sent: 1, failed: 1, finished: true });
    expect((await messagesFor({ runId: run.id })).map((r) => r.status).sort()).toEqual([
      'failed',
      'sent'
    ]);
  });

  test('pages the campaigns list, newest first, with the count of all of them', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    for (const [name, age] of [
      ['Oldest', 3],
      ['Middle', 2],
      ['Newest', 1]
    ] as const) {
      await makeBroadcast(rest.id, { name, createdAt: ago(age * MINUTE) });
    }

    const second = await listBroadcasts(rest.id, { page: 2, perPage: 2, offset: 2 });

    expect(second).toMatchObject({ total: 3, page: 2, perPage: 2 });
    expect(second.rows.map((b) => b.name)).toEqual(['Oldest']);
  });

  test('will not finish a run while a claim is still in flight', async ({ db, email: _email }) => {
    // Regression, a7bfbecb: nobody owed is not enough; another drain's claimed
    // rows may still be going out.
    const { rest, broadcast, run, customers } = await makeBroadcastInFlight({ n: 2 });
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

    expect(await drainOnce()).toMatchObject({ due: 0, finished: false });
    expect((await findRow(campaignRun, run.id)).status).toBe('running');

    await db.update(message).set({ status: 'sent' }).where(eq(message.status, 'pending'));
    expect(await drainOnce()).toMatchObject({ finished: true });
  });

  test('stops mid-batch when the broadcast is cancelled while it sends', async ({ email }) => {
    const { rest, broadcast } = await makeBroadcastInFlight({ n: 3 });
    email.sendEmail.mockImplementationOnce(async () => {
      await cancelBroadcast(rest.id, broadcast.id);
      return { ok: true, id: 're_1' };
    });

    // Asked at every recipient after the first.
    expect(await drainOnce({ stopCheckEvery: 1 })).toMatchObject({
      stopped: true,
      finished: false
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('does not call a broadcast paused mid-batch sent while recipients are left', async ({
    db,
    email
  }) => {
    // Regression, cabe4883: unlike a cancel, a pause leaves the run `running`,
    // so the completion compare-and-set could fire with guests unreached.
    const { rest, broadcast, run } = await makeBroadcastInFlight({ n: 3 });
    email.sendEmail.mockImplementationOnce(async () => {
      await db.execute(sql`update "restaurant" set paused_at = now() where id = ${rest.id}`);
      return { ok: true, id: 're_1' };
    });

    expect(await drainOnce({ stopCheckEvery: 1 })).toMatchObject({
      stopped: true,
      finished: false
    });
    expect((await findRow(campaign, broadcast.id)).status).toBe('sending');
    expect((await findRow(campaignRun, run.id)).status).toBe('running');
  });

  test('starts the run of a sending campaign that has none', async ({ db }) => {
    // Promoted by this tick, or a crash between promotion and `ensureRun`.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });

    expect(await drainOnce()).toMatchObject({ sent: 1 });
    expect(await db.select().from(campaignRun)).toMatchObject([
      { campaignId: broadcast.id, plannedRecipients: 1 }
    ]);
  });

  test('promotes a schedule whose time has come and drains it that tick, once', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const due = await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: ago(MINUTE) });
    const later = await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: ahead(DAY) });

    const first = await tick();
    expect(first.promoted).toBe(1);
    expect(first.runs).toMatchObject([{ campaignId: due.id, sent: 1 }]);
    expect((await findRow(campaign, later.id)).status).toBe('scheduled');

    expect((await tick()).promoted).toBe(0);
  });

  test('drains two runs a tick, one not yet started ahead of one already going', async ({
    db: _db
  }) => {
    // NULLS FIRST is load-bearing: a runless campaign would otherwise sort
    // behind long-running ones on every tick and never start.
    const going = await makeBroadcastInFlight({ n: 1 });
    await rewind(campaignRun, campaignRun.startedAt, going.run.id, DAY);
    const older = await makeBroadcastInFlight({ n: 1 });
    await rewind(campaignRun, campaignRun.startedAt, older.run.id, 2 * DAY);
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const fresh = await makeBroadcast(rest.id, { status: 'sending' });
    // Nothing that is not sending is drained at all.
    for (const status of ['draft', 'sent', 'cancelled']) await makeBroadcast(rest.id, { status });

    const { runs } = await tick();

    expect(runs.map((r) => r.campaignId)).toEqual([fresh.id, older.broadcast.id]);
  });
});

describe('texts in the drain', () => {
  test('mails and texts each guest once, from one offer', async ({ email: _email }) => {
    const { run, customers } = await makeBroadcastInFlight({
      n: 2,
      channels: 'both',
      offerDrop: true
    });

    expect(await drainOnce()).toMatchObject({ sent: 2, sentSms: 2, finished: true });
    for (const c of customers) {
      const mine = await messagesFor({ customerId: c.id, runId: run.id });
      expect(mine.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
      expect(new Set(mine.map((r) => r.offerId)).size).toBe(1);
    }
  });

  test('dials E.164 and leads with the restaurant’s name, with the opt-out wording', async ({
    sms: _sms
  }) => {
    // One toll-free number sends for every restaurant, so the brand line is the
    // only sender identification; the STOP line is the carrier's contract.
    const { rest } = await makeBroadcastInFlight({
      n: 1,
      channels: 'both',
      customer: { phone: '(212) 555-0199' }
    });

    await tick();

    const text = await lastSms();
    expect(text.to).toBe('+12125550199');
    expect(text.body.startsWith(rest.name)).toBe(true);
    expect(text.body).toContain('Half price wings tonight.');
    expect(text.body).toContain('Reply STOP to opt out');
  });

  test('settles a number it cannot dial skipped, and still closes the run', async ({ sms }) => {
    // A recipient with no row is due again every tick; the skipped row lets the run drain.
    const { run } = await makeBroadcastInFlight({
      n: 1,
      channels: 'both',
      customer: { phone: '12345' }
    });

    expect(await drainOnce()).toMatchObject({ sent: 1, sentSms: 0, finished: true });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await messagesFor({ runId: run.id })).toContainEqual(
      expect.objectContaining({ channel: 'sms', status: 'skipped' })
    );
  });

  test('leaves the run open when the day’s texts run out, and finishes it later', async ({
    email
  }) => {
    const { run } = await makeBroadcastInFlight({ n: 1, channels: 'both' });
    await exhaustRateLimit('sms:global');

    expect(await drainOnce()).toMatchObject({
      sent: 1,
      sentSms: 0,
      smsBudgetExhausted: true,
      finished: false
    });

    await clearRateLimit('sms:global');
    expect(await drainOnce()).toMatchObject({ sent: 0, sentSms: 1, finished: true });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await messagesFor({ runId: run.id })).toHaveLength(2);
  });

  test('mints no offer for a recipient with no open channel', async ({ db }) => {
    // Regression, 9903d50e: an offer cited by no message is a tracked link nobody was told about.
    const { run } = await makeBroadcastInFlight({ n: 2, channels: 'sms', offerDrop: true });
    await exhaustRateLimit('sms:global');

    expect(await drainOnce()).toMatchObject({ smsBudgetExhausted: true, finished: false });
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toEqual([]);
    expect(await messagesFor({ runId: run.id })).toEqual([]);

    await clearRateLimit('sms:global');
    expect(await drainOnce()).toMatchObject({ sentSms: 2, finished: true });
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
  });

  test('stops texting for the tick on a Twilio throttle, keeps mailing, and texts next tick', async ({
    email,
    sms
  }) => {
    // The throttle is on the SMS API alone: the emails behind it go, and the
    // released texts stay owed, so the run stays open for the next tick.
    await makeBroadcastInFlight({ n: 2, channels: 'both' });
    sms.sendSms.mockResolvedValue(SMS_THROTTLED);

    expect(await drainOnce()).toMatchObject({
      sent: 2,
      sentSms: 0,
      smsThrottled: true,
      finished: false
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
    expect(sms.sendSms).toHaveBeenCalledTimes(1);

    sms.sendSms.mockResolvedValue({ ok: true, sid: 'SM_ok', status: 'queued' });
    expect(await drainOnce()).toMatchObject({ sent: 0, sentSms: 2, finished: true });
  });

  test('returns the tokens it held for a text when the email leg is throttled', async ({
    email
  }) => {
    // Regression, 8ae9112b: the budget is taken before the offer is minted, and
    // the email's throttle stops the pass before the text's leg runs.
    const { run } = await makeBroadcastInFlight({ n: 1, channels: 'both' });
    email.sendEmail.mockResolvedValue(EMAIL_THROTTLED);

    expect(await drainOnce()).toMatchObject({
      emailThrottled: true,
      stopped: true,
      finished: false
    });
    expect(await messagesFor({ runId: run.id })).toEqual([]);
    const spend = await rateLimitCounts('sms:');
    expect([...spend.values()]).toEqual([0, 0]);
  });

  test('gives each text to one sender when two drains reach it at once', async ({ email, sms }) => {
    // Regression, ae735753: both select the guest as owed on both channels; the
    // claim index decides each leg, and the loser gives back its tokens.
    const { rest, run } = await makeBroadcastInFlight({ n: 1, channels: 'both' });

    const [a, b] = await Promise.all([tick(), tick()]);

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
    expect((await messagesFor({ runId: run.id })).map((r) => r.status)).toEqual(['sent', 'sent']);
    expect((await rateLimitCounts('sms:')).get(`sms:rest:${rest.id}`)).toBe(1);
    expect([...a.runs, ...b.runs].filter((r) => r.finished)).toHaveLength(1);
  });
});

describe('the stale-claim sweep', () => {
  test('settles a claim its Worker abandoned, lets the run finish, and leaves a live one alone', async ({
    email: _email
  }) => {
    // Regression, a7bfbecb.
    const claim = async (s: Awaited<ReturnType<typeof makeBroadcastInFlight>>) =>
      makeMessage(
        {
          restaurantId: s.rest.id,
          customerId: s.customers[0].id,
          campaignId: s.broadcast.id,
          runId: s.run.id,
          recipient: s.customers[0].email
        },
        { status: 'pending' }
      );
    const dead = await makeBroadcastInFlight({ n: 1 });
    const abandoned = await claim(dead);
    await rewind(message, message.createdAt, abandoned.id, (STALE_PENDING_MINUTES + 1) * MINUTE);
    const live = await claim(await makeBroadcastInFlight({ n: 1 }));

    const { swept, runs } = await tick();

    expect(swept).toBe(1);
    expect(await findRow(message, abandoned.id)).toMatchObject({ status: 'failed' });
    expect(runs.find((r) => r.runId === dead.run.id)?.finished).toBe(true);
    expect((await findRow(message, live.id)).status).toBe('pending');
  });

  test('settles an abandoned reminder too, which belongs to no run at all', async ({
    email: _email
  }) => {
    // Regression, a7bfbecb: a stage tests whether a row exists, so a stuck
    // `pending` reminder would silently cost the guest that stage.
    const { rest, welcome, cust, off } = await makeWelcomedOffer();
    const stuck = await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: welcome.id,
        offerId: off.id,
        recipient: cust.email
      },
      { kind: 'reminder', status: 'pending' }
    );
    await rewind(message, message.createdAt, stuck.id, (STALE_PENDING_MINUTES + 1) * MINUTE);

    expect((await tick()).swept).toBe(1);
    expect((await findRow(message, stuck.id)).status).toBe('failed');
  });
});
