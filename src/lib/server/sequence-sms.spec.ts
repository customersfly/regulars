import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeWelcome,
  makeWelcomedGuest
} from '../../tests/support/seed';
import { customer, message } from './db/schema';
import { SEQUENCE_PAGE, countAgedOut, runSequence } from './sequence';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../tests/support/providers')).smsMock()
);

/**
 * Reminder and review-request texts.
 *
 * These stages hang off the issuing campaign, and each gets its own knob —
 * `campaign.reminderChannels` and `campaign.reviewChannels` — rather than
 * riding `channels`. That separation is the thing most worth pinning: turning
 * welcome texts on must not silently start texting reminders four days later,
 * and turning reminder texts off must not silence the review request.
 */

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const DAYS = 86_400_000;

/** A guest four days past their unredeemed offer, so a reminder is due. */
async function reminderDue(
  opts: { reminderChannels?: string; channels?: string } = {},
  custOver: Parameters<typeof makeWelcomedGuest>[1] = { smsConsentAt: new Date() }
) {
  const { rest, welcome, cust } = await makeWelcomedGuest({}, custOver, {
    channels: opts.channels ?? 'both',
    reminderChannels: opts.reminderChannels ?? 'both'
  });
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    {
      issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS)
    }
  );
  return { rest, welcome, cust, off };
}

/** A guest who redeemed yesterday, so a review request is due. */
async function reviewDue(opts: { reviewChannels?: string } = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    {},
    { smsConsentAt: new Date() },
    { reviewChannels: opts.reviewChannels ?? 'both' }
  );
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
    {
      issuedAt: new Date(NOW.getTime() - 6 * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS),
      redeemedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    }
  );
  return { rest, welcome, cust, off };
}

async function rowsFor(offerId: string) {
  const db = await testDb();
  return db.select().from(message).where(eq(message.offerId, offerId));
}

describe('the reminder stage by text', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails and texts the same guest about the same offer', async () => {
    const { rest, cust, off } = await reminderDue();

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 1, failed: 0, failedSms: 0 });
    expect(await sentTo()).toEqual([cust.email]);

    const { sendSms } = await smsSpy();
    const [to, sms] = sendSms.mock.calls[0];
    expect(to).toBe(cust.phone);
    expect(sms.body).toContain(rest.name);
    expect(sms.body).toContain(off.code);

    const rows = await rowsFor(off.id);
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
  });

  it('does not text when only the welcome offer does', async () => {
    // The separation this knob exists for. A restaurant texting its welcome
    // offer has said nothing about texting reminders days later.
    await reminderDue({ channels: 'both', reminderChannels: 'email' });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('texts a guest who unsubscribed from email but consented to texts', async () => {
    // The channels opt out independently (decisions.md §2), so an email
    // unsubscribe must not silence a channel it never covered.
    const { off } = await reminderDue({}, {
      smsConsentAt: new Date(),
      emailOptedOutAt: new Date()
    });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['sms']);
  });

  it('mails a guest who never consented to texts, and only mails them', async () => {
    await reminderDue({}, {});

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('does not email when the sequence is text-only', async () => {
    // 'sms' is a legal value of the column — the SMS arm explicitly accepts it
    // — so the email arm and legs must consult it too, or "text only" silently
    // means "text and email".
    const { off } = await reminderDue({ reminderChannels: 'sms' });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['sms']);
  });

  it('settles an undialable number skipped, so the row stops being selected', async () => {
    // A consented guest with a number predating E.164 validation. Returning
    // silently would re-select this row on every hourly tick for the whole 24h
    // window — and, the batch being age-ordered, it would win a slot each time
    // and starve the rows behind it. The skipped row is what ends that.
    const { off } = await reminderDue({}, { smsConsentAt: new Date(), phone: '12345' });

    const first = await runSequence(ORIGIN, NOW);

    expect(first.reminders).toMatchObject({ sent: 1, sentSms: 0, skipped: 1 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    const [sms] = (await rowsFor(off.id)).filter((r) => r.channel === 'sms');
    expect(sms.status).toBe('skipped');
    expect(sms.error).toContain('unusable');

    // An hour later, nothing is due: the row settled instead of churning.
    const second = await runSequence(ORIGIN, new Date(NOW.getTime() + 3_600_000));
    expect(second.reminders.due).toBe(0);
  });

  it('refunds the budget when the claim is already held', async () => {
    // The offer is selected because its *email* leg is owed, while another
    // pass already holds the SMS claim. The tokens the budget charged bought
    // no send, so they must go back — an hourly job re-charging the same
    // already-claimed row would bleed the day's budget on no-ops.
    const { rest, cust, off } = await reminderDue({}, {
      smsConsentAt: new Date(),
      emailOptedOutAt: null
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: off.campaignId,
        offerId: off.id,
        recipient: cust.phone
      },
      { channel: 'sms', kind: 'reminder', status: 'sent', sentAt: new Date() }
    );

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0 });
    const db = await testDb();
    const counts = await db.execute<{ key: string; count: number }>(
      sql`select key, count from rate_limit where key like 'sms:%'`
    );
    for (const row of counts.rows) expect(Number(row.count)).toBe(0);
  });

  it('comes back for a text whose email already went out', async () => {
    // The per-channel selection rule. Keyed on the email row alone, this offer
    // would never be selected again and the text would simply never happen.
    const { rest, cust, off } = await reminderDue();
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
      { kind: 'reminder', channel: 'email', status: 'sent', sentAt: new Date() }
    );

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 1, sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    expect((await rowsFor(off.id))).toHaveLength(2);
  });

  it('selects nothing once both channels have been sent', async () => {
    const { rest, cust, off } = await reminderDue();
    for (const channel of ['email', 'sms'] as const) {
      await makeMessage(
        { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
        { kind: 'reminder', channel, status: 'sent', sentAt: new Date() }
      );
    }

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders.due).toBe(0);
  });

  it('caches an opt-out on 21610 rather than recording a failure', async () => {
    const { cust, off } = await reminderDue();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'unsubscribed recipient', code: 21610 });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0, failedSms: 0, skipped: 1 });
    const [sms] = (await rowsFor(off.id)).filter((r) => r.channel === 'sms');
    expect(sms.status).toBe('skipped');

    const db = await testDb();
    const [guest] = await db.select().from(customer).where(eq(customer.id, cust.id));
    expect(guest.smsOptedOutAt).toBeInstanceOf(Date);
  });

  it('leaves the guest owed a text when the day’s budget is gone, and claims nothing', async () => {
    const { off } = await reminderDue();
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
    );

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    // Charged before the claim, so there is nothing to unwind and the next
    // hourly pass picks them up.
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['email']);
  });

  it('does not start a leg the run cannot afford', async () => {
    // A guest on both channels costs three units — one for the mail, two for
    // the text — and the budget is charged after each leg, because only then is
    // its cost known. Affordability therefore has to be decided on what a leg
    // could *at worst* cost: checked per recipient instead, two units bought
    // all three, which is how a run crosses the reminder reserve or reports
    // itself clean while over the ceiling.
    //
    // Stopping between the legs costs the guest nothing: the text is simply not
    // claimed, and the next tick still owes it to them.
    const { off } = await reminderDue();

    const { reminders } = await runSequence(ORIGIN, NOW, { budgetUnits: 2 });

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0, stopped: true });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['email']);

    // And the text goes out on the next tick, which has room for it.
    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders).toMatchObject({ sent: 0, sentSms: 1 });
  });

  it('stops texting on a throttle, without re-selecting the released claim', async () => {
    // The one path that *releases* a claim rather than settling it, so the row
    // stays owed — and a stage that kept asking would be handed the same rows
    // until the deadline, each pass a call Twilio has already refused. Once the
    // run knows it cannot text, those rows stop being selected at all, so the
    // stage finishes on an empty page: `stopped` stays false and `throttled` is
    // what says the guests are still owed.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, welcome } = await makeWelcomedGuest({}, { smsConsentAt: new Date() }, {
        channels: 'both',
        reminderChannels: 'sms'
      });
      const offers = [];
      for (let i = 0; i < SEQUENCE_PAGE + 1; i++) {
        const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
        offers.push(
          await makeOffer(
            { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
            {
              issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
              expiresAt: new Date(NOW.getTime() + 10 * DAYS)
            }
          )
        );
      }

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const first = await runSequence(ORIGIN, NOW);

      expect(first.reminders).toMatchObject({ sentSms: 0, failedSms: 0, throttled: true });
      expect(sendSms).toHaveBeenCalledTimes(1);
      // The claim went back, so nobody is blocked from being texted later.
      expect(await rowsFor(offers[0].id)).toEqual([]);

      sendSms.mockResolvedValue({ ok: true, sid: 'SM_ok', status: 'queued' });
      const second = await runSequence(ORIGIN, NOW);
      expect(second.reminders).toMatchObject({ sentSms: SEQUENCE_PAGE + 1, stopped: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let a page of capped-out texts hold the page against email', async () => {
    // The spend-cap twin of the test below, and the harsher one: the cap is
    // refused *before* the claim, so the page claims nothing at all. Excluding
    // the capped restaurant from the query is not enough on its own — the pass
    // has to recognise that it learned something, or the no-progress stop ends
    // the stage one query before the narrower page it just earned. Nothing was
    // sent at all when it did.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      // Text-only, so there is no email leg on these rows to make progress with.
      const texter = await makeWelcomedGuest({}, { smsConsentAt: new Date() }, {
        channels: 'both',
        reminderChannels: 'sms'
      });
      for (let i = 0; i < SEQUENCE_PAGE; i++) {
        const cust = await makeCustomer(texter.rest.id, { smsConsentAt: new Date() });
        await makeOffer(
          { restaurantId: texter.rest.id, customerId: cust.id, campaignId: texter.welcome.id },
          {
            issuedAt: new Date(NOW.getTime() - 6 * DAYS),
            expiresAt: new Date(NOW.getTime() + 10 * DAYS)
          }
        );
      }

      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      await makeOffer(
        { restaurantId: mailer.rest.id, customerId: mailer.cust.id, campaignId: mailer.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );

      const db = await testDb();
      await db.execute(
        sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
      );

      const { reminders } = await runSequence(ORIGIN, NOW);

      expect(reminders.sent).toBe(1);
      expect(await sentTo()).toEqual([mailer.cust.email]);
      const { sendSms } = await smsSpy();
      expect(sendSms).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let a full page of owed texts hold the page against email', async () => {
    // The sharper version of the test below, and the one that matters: a single
    // blocked row leaves fourteen slots for email to make progress in, which is
    // enough to hide this. A *full page* of older offers left owed by the
    // throttle wins the age-ordered page every pass, claims nothing, and the
    // stage gives up — with the younger email-only offer behind them never
    // selected at all. The debt has to leave the query, not just the send.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const texter = await makeWelcomedGuest({}, { smsConsentAt: new Date() }, {
        channels: 'both',
        reminderChannels: 'both'
      });
      for (let i = 0; i < SEQUENCE_PAGE; i++) {
        const cust = await makeCustomer(texter.rest.id, { smsConsentAt: new Date() });
        await makeOffer(
          { restaurantId: texter.rest.id, customerId: cust.id, campaignId: texter.welcome.id },
          {
            // Older than the email-only offer below, so they fill the page.
            issuedAt: new Date(NOW.getTime() - 6 * DAYS),
            expiresAt: new Date(NOW.getTime() + 10 * DAYS)
          }
        );
      }

      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      await makeOffer(
        { restaurantId: mailer.rest.id, customerId: mailer.cust.id, campaignId: mailer.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const { reminders } = await runSequence(ORIGIN, NOW);

      expect(reminders.sent).toBe(SEQUENCE_PAGE + 1);
      expect(await sentTo()).toContain(mailer.cust.email);
      expect(reminders.throttled).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let one restaurant’s throttle truncate another’s emails', async () => {
    // The throttle flag is per *run*, so a stop keyed on it ended the drain for
    // everybody: one restaurant's 429 capped the whole run at a single page,
    // putting the 360-a-day ceiling back for restaurants that do not even text.
    // The drain stops on a page it cannot progress, and an email page progresses
    // fine while Twilio is refusing texts.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      // Oldest offer in the window, so its text is the first thing tried.
      const texter = await makeWelcomedGuest({}, { smsConsentAt: new Date() }, {
        channels: 'both',
        reminderChannels: 'both'
      });
      await makeOffer(
        { restaurantId: texter.rest.id, customerId: texter.cust.id, campaignId: texter.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 6 * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );

      // A different restaurant, on email alone, with more than one page of them.
      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      for (let i = 0; i < SEQUENCE_PAGE + 10; i++) {
        const cust = await makeCustomer(mailer.rest.id);
        await makeOffer(
          { restaurantId: mailer.rest.id, customerId: cust.id, campaignId: mailer.welcome.id },
          {
            issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
            expiresAt: new Date(NOW.getTime() + 10 * DAYS)
          }
        );
      }

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const { reminders } = await runSequence(ORIGIN, NOW);

      // Every email, both restaurants, despite the 429 on the first row.
      expect(reminders.sent).toBe(SEQUENCE_PAGE + 11);
      expect(await sentTo()).toHaveLength(SEQUENCE_PAGE + 11);
      expect(sendSms).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the review-request stage by text', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('sends the short redirect, not the restaurant’s raw Google link', async () => {
    // A Google review URL is arbitrary and often over ninety characters, and a
    // truncated URL is a dead one — which is the whole reason /review/[token]
    // exists.
    const { rest, off } = await reviewDue();

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ sent: 1, sentSms: 1 });
    const { sendSms } = await smsSpy();
    const [, sms] = sendSms.mock.calls[0];
    expect(sms.body).toContain(`${ORIGIN}/review/${off.token}`);
    expect(sms.body).not.toContain(rest.googleReviewUrl);
  });

  it('does not text when the sequence is on email alone', async () => {
    await reviewDue({ reviewChannels: 'email' });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });
});

describe('which campaigns get follow-ups at all', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** A broadcast-issued offer, sitting wherever `over` puts it. */
  async function broadcastOffer(over: Parameters<typeof makeOffer>[1]) {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const blast = await makeBroadcast(rest.id, { status: 'sent', channels: 'both' });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: blast.id },
      over
    );
    return { rest, cust, off };
  }

  it('sends no reminder for a broadcast-issued offer', async () => {
    // A broadcast is one message by definition (STAGE_CAMPAIGN_TYPES): a
    // "still waiting for you" text days after a blast is a second campaign
    // nobody composed. This offer sits squarely inside the reminder window
    // and is still never selected.
    const { off } = await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS)
    });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await sentTo()).toEqual([]);
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('sends no review request for a broadcast-issued redemption', async () => {
    // The backstop half of the welcome-only rule; the inline half is pinned in
    // redeem/server.spec.ts. The redemption is inside the review window and
    // the guest could be reached on both channels — the type is what excludes.
    const { off } = await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - 6 * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS),
      redeemedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('reminds a birthday-issued offer on that row’s own channels', async () => {
    // Birthday offers get reminders — and the SMS leg answers to the birthday
    // campaign's own `reminderChannels`, not the welcome one's. Two
    // restaurants, one per setting, so both directions are pinned: the
    // 'email' row must not text and the 'both' row must — a filter that
    // quietly scoped the SMS arm to welcome rows would pass the first and
    // fail the second.
    const birthdayGuest = async (reminderChannels: string) => {
      const rest = await makeRestaurant();
      const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      const { campaign: bday } = await makeWelcome(rest.id, {
        type: 'birthday',
        name: 'Birthday offer',
        reminderChannels
      });
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: bday.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );
      return cust;
    };

    const mailOnly = await birthdayGuest('email');
    const texted = await birthdayGuest('both');

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 2, sentSms: 1 });
    expect((await sentTo()).sort()).toEqual([mailOnly.email, texted.email].sort());
    const { sendSms } = await smsSpy();
    expect(sendSms).toHaveBeenCalledTimes(1);
    expect(sendSms.mock.calls[0][0]).toBe(texted.phone);
  });

  it('sends no review request for a birthday-issued redemption', async () => {
    // The ask belongs to the first-visit loop; a birthday redemption is a
    // regular already. `reviewChannels` sits at its 'both' default on this row
    // and still buys nothing — the type filter is what decides.
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const { campaign: bday } = await makeWelcome(rest.id, {
      type: 'birthday',
      name: 'Birthday offer',
      reviewChannels: 'both'
    });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: bday.id },
      {
        issuedAt: new Date(NOW.getTime() - 6 * DAYS),
        expiresAt: new Date(NOW.getTime() + 10 * DAYS),
        redeemedAt: new Date(NOW.getTime() - 1.5 * DAYS)
      }
    );

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('does not count a broadcast offer as aged out', async () => {
    // The counter answers with the sender's own rule: an offer the job would
    // never select is deliberately unsent, not a loss to warn about.
    await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - (7 + 1 / 24) * DAYS),
      expiresAt: new Date(NOW.getTime() + 10 * DAYS)
    });

    expect(await countAgedOut('reminder', NOW)).toBe(0);
  });
});

describe('counting age-out when the run could not text', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('still counts a text nobody could send, after a throttle', async () => {
    // The one place the counter deliberately parts company with the sender.
    // `stillOwed` drops the SMS arm once a run has been throttled — right for
    // choosing what to send next, and exactly wrong for counting what was lost,
    // because a guest whose text died to a 429 and who then aged out *is* the
    // loss. Reusing the run's pass state here would quietly subtract precisely
    // the cases worth reporting, and every other test in this file would still
    // pass.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, welcome } = await makeWelcomedGuest({}, { smsConsentAt: new Date() }, {
        channels: 'both',
        reminderChannels: 'sms'
      });

      // One still due, whose text Twilio refuses — that is what throttles the run.
      const due = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      await makeOffer(
        { restaurantId: rest.id, customerId: due.id, campaignId: welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );

      // And one that has just fallen out of the window still owed its text.
      const lost = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      await makeOffer(
        { restaurantId: rest.id, customerId: lost.id, campaignId: welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - (7 + 1 / 24) * DAYS),
          expiresAt: new Date(NOW.getTime() + 10 * DAYS)
        }
      );

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const { reminders } = await runSequence(ORIGIN, NOW);

      expect(reminders.throttled).toBe(true);
      expect(reminders.agedOut).toBe(1);
      // And the same answer asked directly, with no run in the picture at all.
      expect(await countAgedOut('reminder', NOW)).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
