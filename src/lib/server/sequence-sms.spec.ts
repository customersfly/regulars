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
import { runSequence } from './sequence';
import { SEQUENCE_PAGE, countAgedOut } from './stages';

/**
 * Reminder and review-request texts. Each stage has its own channel column
 * (`reminderChannels`, `reviewChannels`) rather than riding `channels`.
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
      issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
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
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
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
    expect(sms.body).toContain(`${ORIGIN}/go/${off.token}`);

    const rows = await rowsFor(off.id);
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
  });

  it('does not text when only the welcome offer does', async () => {
    await reminderDue({ channels: 'both', reminderChannels: 'email' });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('texts a guest who unsubscribed from email but consented to texts', async () => {
    const { off } = await reminderDue(
      {},
      {
        smsConsentAt: new Date(),
        emailOptedOutAt: new Date()
      }
    );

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
    // The email arm must consult the column too, or "text only" means "text and email".
    const { off } = await reminderDue({ reminderChannels: 'sms' });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['sms']);
  });

  it('settles an undialable number skipped, so the row stops being selected', async () => {
    // Without the skipped row this age-ordered row would win a slot on every tick and starve the rest.
    const { off } = await reminderDue({}, { smsConsentAt: new Date(), phone: '12345' });

    const first = await runSequence(ORIGIN, NOW);

    expect(first.reminders).toMatchObject({ sent: 1, sentSms: 0, skipped: 1 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    const [sms] = (await rowsFor(off.id)).filter((r) => r.channel === 'sms');
    expect(sms.status).toBe('skipped');
    expect(sms.error).toContain('unusable');

    const second = await runSequence(ORIGIN, new Date(NOW.getTime() + 3_600_000));
    expect(second.reminders.due).toBe(0);
  });

  it('refunds the budget when the claim is already held', async () => {
    // Selected for its email leg while another pass holds the SMS claim: the
    // tokens charged bought no send, so they go back.
    const { rest, cust, off } = await reminderDue(
      {},
      {
        smsConsentAt: new Date(),
        emailOptedOutAt: null
      }
    );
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
    // Selection is per channel: keyed on the email row alone, the text would never happen.
    const { rest, cust, off } = await reminderDue();
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
      { kind: 'reminder', channel: 'email', status: 'sent', sentAt: new Date() }
    );

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 1, sent: 0, sentSms: 1 });
    expect(await sentTo()).toEqual([]);
    expect(await rowsFor(off.id)).toHaveLength(2);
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
    // Charged before the claim, so there is nothing to unwind.
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['email']);
  });

  it('does not start a leg the run cannot afford', async () => {
    // Affordability is decided per leg on its worst-case cost, not per recipient:
    // a both-channel guest costs three units, and two must not buy all three.
    const { off } = await reminderDue();

    const { reminders } = await runSequence(ORIGIN, NOW, { budgetUnits: 2 });

    expect(reminders).toMatchObject({ sent: 1, sentSms: 0, stopped: true });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await rowsFor(off.id)).map((r) => r.channel)).toEqual(['email']);

    const second = await runSequence(ORIGIN, NOW);
    expect(second.reminders).toMatchObject({ sent: 0, sentSms: 1 });
  });

  it('stops texting on a throttle, without re-selecting the released claim', async () => {
    // A throttle releases the claim rather than settling it; once the run knows it
    // cannot text, those rows stop being selected, so `stopped` stays false.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, welcome } = await makeWelcomedGuest(
        {},
        { smsConsentAt: new Date() },
        {
          channels: 'both',
          reminderChannels: 'sms'
        }
      );
      const offers = [];
      for (let i = 0; i < SEQUENCE_PAGE + 1; i++) {
        const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
        offers.push(
          await makeOffer(
            { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
            {
              issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
            }
          )
        );
      }

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const first = await runSequence(ORIGIN, NOW);

      expect(first.reminders).toMatchObject({ sentSms: 0, failedSms: 0, throttled: true });
      expect(sendSms).toHaveBeenCalledTimes(1);
      expect(await rowsFor(offers[0].id)).toEqual([]);

      sendSms.mockResolvedValue({ ok: true, sid: 'SM_ok', status: 'queued' });
      const second = await runSequence(ORIGIN, NOW);
      expect(second.reminders).toMatchObject({ sentSms: SEQUENCE_PAGE + 1, stopped: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let a page of capped-out texts hold the page against email', async () => {
    // The cap is refused before the claim, so the page claims nothing; the pass
    // must count that as progress or the no-progress stop ends the stage early.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      // Text-only, so there is no email leg on these rows to make progress with.
      const texter = await makeWelcomedGuest(
        {},
        { smsConsentAt: new Date() },
        {
          channels: 'both',
          reminderChannels: 'sms'
        }
      );
      for (let i = 0; i < SEQUENCE_PAGE; i++) {
        const cust = await makeCustomer(texter.rest.id, { smsConsentAt: new Date() });
        await makeOffer(
          { restaurantId: texter.rest.id, customerId: cust.id, campaignId: texter.welcome.id },
          {
            issuedAt: new Date(NOW.getTime() - 6 * DAYS)
          }
        );
      }

      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      await makeOffer(
        { restaurantId: mailer.rest.id, customerId: mailer.cust.id, campaignId: mailer.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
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
    // A full page of older throttled offers wins the age-ordered page every pass
    // and claims nothing; the debt has to leave the query, not just the send.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const texter = await makeWelcomedGuest(
        {},
        { smsConsentAt: new Date() },
        {
          channels: 'both',
          reminderChannels: 'both'
        }
      );
      for (let i = 0; i < SEQUENCE_PAGE; i++) {
        const cust = await makeCustomer(texter.rest.id, { smsConsentAt: new Date() });
        await makeOffer(
          { restaurantId: texter.rest.id, customerId: cust.id, campaignId: texter.welcome.id },
          {
            // Older than the email-only offer below, so they fill the page.
            issuedAt: new Date(NOW.getTime() - 6 * DAYS)
          }
        );
      }

      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      await makeOffer(
        { restaurantId: mailer.rest.id, customerId: mailer.cust.id, campaignId: mailer.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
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
    // The throttle flag is per run; the stop must key on page progress, not on it.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      // Oldest offer in the window, so its text is the first thing tried.
      const texter = await makeWelcomedGuest(
        {},
        { smsConsentAt: new Date() },
        {
          channels: 'both',
          reminderChannels: 'both'
        }
      );
      await makeOffer(
        { restaurantId: texter.rest.id, customerId: texter.cust.id, campaignId: texter.welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 6 * DAYS)
        }
      );

      // A different restaurant, on email alone, with more than one page of them.
      const mailer = await makeWelcomedGuest({}, {}, { reminderChannels: 'email' });
      for (let i = 0; i < SEQUENCE_PAGE + 10; i++) {
        const cust = await makeCustomer(mailer.rest.id);
        await makeOffer(
          { restaurantId: mailer.rest.id, customerId: cust.id, campaignId: mailer.welcome.id },
          {
            issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
          }
        );
      }

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const { reminders } = await runSequence(ORIGIN, NOW);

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
    // Inside the reminder window and still never selected (the reminder's `follows`).
    const { off } = await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
    });

    const { reminders } = await runSequence(ORIGIN, NOW);

    expect(reminders).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await sentTo()).toEqual([]);
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('sends no review request for a broadcast-issued redemption', async () => {
    // Inside the review window, reachable on both channels; the type is what excludes.
    const { off } = await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - 6 * DAYS),
      clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
    });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('reminds a birthday-issued offer on that row’s own channels', async () => {
    // One restaurant per setting, so both directions are pinned: a filter that
    // scoped the SMS arm to welcome rows would pass 'email' and fail 'both'.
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
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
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
    // `reviewChannels` is 'both' and still buys nothing; the type filter decides.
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
        clickedAt: new Date(NOW.getTime() - 1.5 * DAYS)
      }
    );

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0, sentSms: 0 });
    expect(await rowsFor(off.id)).toEqual([]);
  });

  it('does not count a broadcast offer as aged out', async () => {
    // An offer the job would never select is deliberately unsent, not a loss.
    await broadcastOffer({
      issuedAt: new Date(NOW.getTime() - (7 + 1 / 24) * DAYS)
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
    // `stillOwed` drops the SMS arm after a throttle; the counter must not reuse
    // that pass state, or it subtracts exactly the losses worth reporting.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, welcome } = await makeWelcomedGuest(
        {},
        { smsConsentAt: new Date() },
        {
          channels: 'both',
          reminderChannels: 'sms'
        }
      );

      // One still due, whose refused text throttles the run.
      const due = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      await makeOffer(
        { restaurantId: rest.id, customerId: due.id, campaignId: welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - 4.5 * DAYS)
        }
      );

      // And one that has just fallen out of the window still owed its text.
      const lost = await makeCustomer(rest.id, { smsConsentAt: new Date() });
      await makeOffer(
        { restaurantId: rest.id, customerId: lost.id, campaignId: welcome.id },
        {
          issuedAt: new Date(NOW.getTime() - (7 + 1 / 24) * DAYS)
        }
      );

      const { sendSms } = await smsSpy();
      sendSms.mockResolvedValue({ ok: false, error: 'too many requests', rateLimited: true });

      const { reminders } = await runSequence(ORIGIN, NOW);

      expect(reminders.throttled).toBe(true);
      expect(reminders.agedOut).toBe(1);
      expect(await countAgedOut('reminder', NOW)).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
