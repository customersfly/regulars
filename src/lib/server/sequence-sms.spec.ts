import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import { makeMessage, makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { customer, message } from './db/schema';
import { runSequence } from './sequence';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../tests/support/providers')).smsMock()
);

/**
 * Reminder and review-request texts.
 *
 * These stages hang off the *welcome* campaign, so they get their own knob —
 * `campaign.sequenceChannels` — rather than riding `channels`. That separation
 * is the thing most worth pinning: turning welcome texts on must not silently
 * start texting reminders four days later.
 */

const ORIGIN = 'https://test.local';
const NOW = new Date('2026-07-22T12:00:00Z');
const DAYS = 86_400_000;

/** A guest four days past their unredeemed offer, so a reminder is due. */
async function reminderDue(
  opts: { sequenceChannels?: string; channels?: string } = {},
  custOver: Parameters<typeof makeWelcomedGuest>[1] = { smsConsentAt: new Date() }
) {
  const { rest, welcome, cust } = await makeWelcomedGuest({}, custOver, {
    channels: opts.channels ?? 'both',
    sequenceChannels: opts.sequenceChannels ?? 'both'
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
async function reviewDue(opts: { sequenceChannels?: string } = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    {},
    { smsConsentAt: new Date() },
    { sequenceChannels: opts.sequenceChannels ?? 'both' }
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
    await reminderDue({ channels: 'both', sequenceChannels: 'email' });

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
    await reviewDue({ sequenceChannels: 'email' });

    const { reviewRequests } = await runSequence(ORIGIN, NOW);

    expect(reviewRequests).toMatchObject({ sent: 1, sentSms: 0 });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
  });
});
