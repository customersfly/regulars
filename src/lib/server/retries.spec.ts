import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { DAY, ORIGIN, ago } from '../../tests/support/clock';
import { findRow, messagesFor, testDb } from '../../tests/support/db';
import {
  EMAIL_THROTTLED,
  lastEmail,
  lastSms,
  SMS_STOP,
  SMS_THROTTLED
} from '../../tests/support/providers';
import { exhaustRateLimit, rateLimitCount, rateLimitCounts } from '../../tests/support/rate-limit';
import { makeFailedSend, type FailedKind } from '../../tests/support/scenes';
import { FIRST_PAGE, makeMessage, makeRestaurant } from '../../tests/support/seed';
import { test, type Fixtures } from '../../tests/support/test';
import { campaign, customer, message, offer, offerTemplate } from './db/schema';
import { listFailedSends, retryMessage, sendStopped, type RetryFailure } from './retries';

/**
 * The failed-send worklist and the admin retry: why a row's button is greyed
 * out (the list and the retry ask one question), the claim on the row itself,
 * and each kind of message re-rendered as itself. What a provider's answer
 * means for the row is delivery.spec's; here is only what the admin is told.
 */

type Scene = Awaited<ReturnType<typeof makeFailedSend>>;

const retry = (s: Scene) => retryMessage(s.rest.id, s.row.id, ORIGIN);

async function reasonFor(s: Scene): Promise<RetryFailure | null | undefined> {
  const listed = await listFailedSends(s.rest.id, FIRST_PAGE);
  return listed.rows.find((r) => r.id === s.row.id)?.blockedReason;
}

/** Retires every offer of the campaign the row is ledgered under. */
async function retireOffers(s: Scene) {
  const db = await testDb();
  await db
    .update(offerTemplate)
    .set({ retiredAt: new Date() })
    .where(eq(offerTemplate.campaignId, s.campaignId));
  return s;
}

describe('the worklist', () => {
  test('lists what failed, by kind, and offers a retry when nothing blocks it', async ({
    db: _db
  }) => {
    const s = await makeFailedSend('referral-invite');

    const listed = await listFailedSends(s.rest.id, FIRST_PAGE);

    expect(listed.total).toBe(1);
    expect(listed.rows[0]).toMatchObject({
      id: s.row.id,
      kind: 'referral-invite',
      attempts: 1,
      blockedReason: null
    });
  });

  test('never lists a deliberate non-send, or another restaurant’s failures', async ({
    db: _db
  }) => {
    const s = await makeFailedSend('welcome', 'email', { message: { status: 'skipped' } });
    await makeFailedSend('welcome');

    expect((await listFailedSends(s.rest.id, FIRST_PAGE)).total).toBe(0);
    expect((await listFailedSends((await makeRestaurant()).id, FIRST_PAGE)).total).toBe(0);
  });

  test.for<[string, RetryFailure, () => Promise<Scene>]>([
    [
      'at a paused restaurant',
      'paused',
      () => makeFailedSend('welcome', 'email', { restaurant: { pausedAt: new Date() } })
    ],
    [
      'who unsubscribed from email',
      'opted-out',
      () => makeFailedSend('welcome', 'email', { customer: { emailOptedOutAt: new Date() } })
    ],
    [
      'who never agreed to texts',
      'opted-out',
      () => makeFailedSend('welcome', 'sms', { customer: { smsConsentAt: null } })
    ],
    [
      // Checked in the list, not only at send time, or each click spends SMS budget to rediscover it.
      'with a number we cannot dial',
      'bad-number',
      () => makeFailedSend('welcome', 'sms', { customer: { phone: 'not a phone' } })
    ],
    [
      'whose gift was used online',
      'offer-clicked',
      () => makeFailedSend('reminder', 'email', { offer: { clickedAt: new Date() } })
    ],
    [
      'whose gift was redeemed in store',
      'offer-redeemed',
      () => makeFailedSend('reminder', 'email', { offer: { redeemedAt: new Date() } })
    ],
    [
      'asked to review a visit that never happened',
      'offer-not-clicked',
      () => makeFailedSend('review-request', 'email', { offer: { clickedAt: null } })
    ],
    [
      'asked to review where the link was removed',
      'no-review-url',
      () => makeFailedSend('review-request', 'email', { restaurant: { googleReviewUrl: null } })
    ],
    [
      'of a cancelled broadcast',
      'cancelled',
      () => makeFailedSend('broadcast', 'email', { campaign: { status: 'cancelled' } })
    ],
    [
      'of a cancelled run',
      'cancelled',
      () =>
        makeFailedSend('broadcast', 'email', {
          campaign: { status: 'sending' },
          run: { status: 'cancelled' }
        })
    ],
    [
      // The invite is ledgered under the programme, so its off switch is the campaign's status.
      'invited while the programme is off',
      'cancelled',
      () => makeFailedSend('referral-invite', 'email', { campaign: { status: 'draft' } })
    ],
    [
      'rewarded while the programme is off',
      'cancelled',
      () => makeFailedSend('referral-reward', 'email', { campaign: { status: 'draft' } })
    ],
    [
      'invited with no reward left to promise',
      'offer-missing',
      async () => retireOffers(await makeFailedSend('referral-invite'))
    ]
  ])(
    'greys out a retry to a guest %s, and the retry refuses it',
    async ([, reason, scene], { email, sms }) => {
      const s = await scene();

      expect(await reasonFor(s)).toBe(reason);
      // The action refuses too, so the list cannot promise what the action would deny.
      expect(await retry(s)).toEqual({ ok: false, reason });
      expect(email.sendEmail).not.toHaveBeenCalled();
      expect(sms.sendSms).not.toHaveBeenCalled();
    }
  );

  test('still offers a retry from a broadcast that merely finished', async ({ db: _db }) => {
    // Only a stopped broadcast blocks; `sent` and `done` are resendable.
    expect(await reasonFor(await makeFailedSend('broadcast'))).toBeNull();
  });
});

describe('duplicate welcome rows', () => {
  /** Two failed welcome rows against one offer: legal, since the claim index exempts 'initial'. */
  async function siblings() {
    const s = await makeFailedSend('welcome');
    await makeMessage(
      {
        restaurantId: s.rest.id,
        customerId: s.cust.id,
        campaignId: s.campaignId,
        offerId: s.off!.id,
        recipient: s.cust.email
      },
      { status: 'failed', error: 'connection reset' }
    );
    const [lowest, highest] = (await messagesFor({ offerId: s.off!.id })).sort((a, b) =>
      a.id < b.id ? -1 : 1
    );
    return { ...s, lowest: { ...s, row: lowest }, highest: { ...s, row: highest } };
  }

  test('offers only the lowest id, and refuses the other without spending an attempt', async ({
    email
  }) => {
    // Regression, bfe19caf: the winner is decided inside the claim, by lowest
    // id; a check for a sent sibling beforehand says clear to both admins.
    const { lowest, highest } = await siblings();

    expect(await reasonFor(lowest)).toBeNull();
    expect(await reasonFor(highest)).toBe('superseded');
    expect(await retry(highest)).toEqual({ ok: false, reason: 'superseded' });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect((await findRow(message, highest.row.id)).attempts).toBe(1);
  });

  test('calls the other already-delivered once the lowest has sent', async ({ email: _email }) => {
    // Regression, bfe19caf.
    const { lowest, highest } = await siblings();
    expect(await retry(lowest)).toEqual({ ok: true });

    expect(await reasonFor(highest)).toBe('already-delivered');
    expect(await retry(highest)).toEqual({ ok: false, reason: 'already-delivered' });
  });
  test('decides inside the claim, so a sibling sent after the read still wins', async ({
    email
  }) => {
    // The list read says clear; a sibling for the same offer and channel is
    // sent before the claim. The read, then the sibling, then the claim: only
    // the claim's own sibling check can refuse it.
    const s = await makeFailedSend('welcome');

    const [result] = await Promise.all([
      retry(s),
      makeMessage(
        {
          restaurantId: s.rest.id,
          customerId: s.cust.id,
          campaignId: s.campaignId,
          offerId: s.off!.id,
          recipient: s.cust.email
        },
        { status: 'sent' }
      )
    ]);

    expect(result).toEqual({ ok: false, reason: 'already-retrying' });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect((await findRow(message, s.row.id)).attempts).toBe(1);
  });
});

describe('retryMessage', () => {
  test('re-sends on the same row and replaces every trace of the last attempt', async ({
    email
  }) => {
    // Regression, bfe19caf: the webhook finds the row by provider id and guards
    // its timestamps with `is null`, so kept ones would let a late bounce for
    // the old send flip this row, and discard this attempt's own events.
    const s = await makeFailedSend('welcome', 'email', {
      message: {
        providerId: 're_old',
        sentAt: ago(2 * DAY),
        deliveredAt: ago(2 * DAY),
        clickedAt: ago(2 * DAY),
        error: 'hard bounce'
      }
    });
    email.sendEmail.mockResolvedValue({ ok: true, id: 're_new' });

    expect(await retry(s)).toEqual({ ok: true });

    expect(await findRow(message, s.row.id)).toMatchObject({
      status: 'sent',
      attempts: 2,
      providerId: 're_new',
      error: null,
      deliveredAt: null,
      clickedAt: null
    });
  });

  test('is claimed once, so two clicks at once make one send', async ({ email }) => {
    // Regression, bfe19caf: both read the row before either claims it, the
    // window the compare-and-set on `attempts` closes.
    const s = await makeFailedSend('welcome');

    const results = await Promise.all([retry(s), retry(s)]);

    expect(results).toContainEqual({ ok: true });
    expect(results).toContainEqual({ ok: false, reason: 'already-retrying' });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect((await findRow(message, s.row.id)).attempts).toBe(2);
  });

  test('does not send a reminder whose gift was used between the list read and the claim', async ({
    db,
    email
  }) => {
    // Regression, #148: the row stays `failed`, so the click leaves nothing on
    // it for the compare-and-set to catch; the claim re-asserts the offer's
    // state itself. The read, then the click, then the claim.
    const s = await makeFailedSend('reminder');

    const [result] = await Promise.all([
      retry(s),
      db.update(offer).set({ clickedAt: new Date() }).where(eq(offer.id, s.off!.id))
    ]);

    expect(result).toEqual({ ok: false, reason: 'already-retrying' });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect((await findRow(message, s.row.id)).attempts).toBe(1);
  });

  test('spends the day’s retry allowance on a genuine attempt only', async ({ email: _email }) => {
    // A row that can never succeed must not eat the allowance one click at a time.
    const refused = await makeFailedSend('welcome', 'email', {
      restaurant: { pausedAt: new Date() }
    });
    for (let i = 0; i < 3; i++) await retry(refused);
    expect((await rateLimitCounts('retry:')).size).toBe(0);

    const genuine = await makeFailedSend('welcome');
    await retry(genuine);
    expect(await rateLimitCount(`retry:email:${genuine.rest.id}`)).toBe(1);
  });

  test('refuses a row of another restaurant’s, or one that is no longer failed', async ({
    email
  }) => {
    const s = await makeFailedSend('welcome');
    const other = await makeRestaurant();
    expect(await retryMessage(other.id, s.row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'not-failed'
    });

    const sent = await makeFailedSend('welcome', 'email', { message: { status: 'sent' } });
    expect(await retry(sent)).toEqual({ ok: false, reason: 'not-failed' });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('what the admin is told', () => {
  interface Answer {
    label: string;
    channel: 'email' | 'sms';
    answer: (spies: Pick<Fixtures, 'email' | 'sms'>) => Promise<unknown>;
    reason: RetryFailure;
    status: 'failed' | 'skipped';
    /** The provider was reached, so the row's error must stop describing the last attempt. */
    rewrites: boolean;
  }

  test.for<Answer>([
    {
      label: 'Resend declines on its limits',
      channel: 'email',
      answer: async ({ email }) => email.sendEmail.mockResolvedValue(EMAIL_THROTTLED),
      reason: 'rate-limited',
      status: 'failed',
      rewrites: true
    },
    {
      label: 'Resend refuses the address',
      channel: 'email',
      answer: async ({ email }) =>
        email.sendEmail.mockResolvedValue({ ok: false, error: 'bad address' }),
      reason: 'send-failed',
      status: 'failed',
      rewrites: true
    },
    {
      label: 'Twilio throttles',
      channel: 'sms',
      answer: async ({ sms }) => sms.sendSms.mockResolvedValue(SMS_THROTTLED),
      reason: 'rate-limited',
      status: 'failed',
      rewrites: true
    },
    {
      // A text refused on a spent budget answers to the same budget tomorrow.
      label: 'the day’s SMS spend is gone',
      channel: 'sms',
      answer: () => exhaustRateLimit('sms:global'),
      reason: 'rate-limited',
      status: 'failed',
      rewrites: false
    },
    {
      // Left `failed`, the row would invite another billed call to a blocked number.
      label: 'Twilio says the guest replied STOP',
      channel: 'sms',
      answer: async ({ sms }) => sms.sendSms.mockResolvedValue(SMS_STOP),
      reason: 'opted-out',
      status: 'skipped',
      rewrites: true
    }
  ])('says why when $label, and leaves the row where it belongs', async (c, { email, sms }) => {
    const s = await makeFailedSend('welcome', c.channel, { message: { error: 'hard bounce' } });
    await c.answer({ email, sms });

    expect(await retry(s)).toEqual({ ok: false, reason: c.reason });

    const after = await findRow(message, s.row.id);
    expect(after).toMatchObject({ status: c.status, sentAt: null });
    if (c.rewrites) expect(after.error).not.toBe('hard bounce');
    // On the worklist while failed; a skipped row is not, so no second click reaches Twilio.
    expect((await listFailedSends(s.rest.id, FIRST_PAGE)).total).toBe(
      c.status === 'failed' ? 1 : 0
    );
  });

  test('gives the spend back when Twilio throttles, and keeps it for a billed STOP', async ({
    sms
  }) => {
    const throttled = await makeFailedSend('welcome', 'sms');
    sms.sendSms.mockResolvedValueOnce(SMS_THROTTLED);
    await retry(throttled);
    expect(await rateLimitCount(`sms:rest:${throttled.rest.id}`)).toBe(0);

    const stopped = await makeFailedSend('welcome', 'sms');
    sms.sendSms.mockResolvedValueOnce(SMS_STOP);
    await retry(stopped);
    expect(await rateLimitCount(`sms:rest:${stopped.rest.id}`)).toBe(1);
    expect((await findRow(customer, stopped.cust.id)).smsOptedOutAt).toBeInstanceOf(Date);
  });
});

describe('each kind, re-rendered as itself', () => {
  type Check = (s: Scene) => Promise<void>;
  const goLink = (s: Scene) => `${ORIGIN}/go/${s.off!.token}`;

  test.for<[FailedKind, 'email' | 'sms', Check]>([
    [
      // This path selects an explicit column list; the postal address must reach the footer.
      'welcome',
      'email',
      async (s) => {
        const mail = await lastEmail();
        expect(mail.html).toContain(goLink(s));
        expect(mail.text).toContain('12 Harbour Row, Portland, ME 04101');
      }
    ],
    [
      'reminder',
      'email',
      async (s) => {
        expect((await lastEmail()).html).toContain(goLink(s));
      }
    ],
    [
      // Regression, 6baf23d4: a birthday row carries a run and `initial` like a
      // broadcast's; dispatched on the run alone it went out as the campaign's
      // empty broadcast copy.
      'birthday',
      'email',
      async (s) => {
        const mail = await lastEmail();
        expect(mail.subject).not.toBe('');
        expect(mail.html).toContain(goLink(s));
        expect(mail.text).toContain('A free dessert to celebrate your birthday');
      }
    ],
    [
      // The copy as the campaign froze it once it started sending.
      'broadcast',
      'email',
      async (s) => {
        const blast = await findRow(campaign, s.campaignId);
        const mail = await lastEmail();
        expect(mail.subject).toBe(blast.subject);
        expect(mail.html).toContain(blast.body!);
      }
    ],
    [
      // Regression, ae735753: the welcome template would send a code from an
      // offer this guest was never sent.
      'broadcast',
      'sms',
      async (s) => {
        const text = await lastSms();
        expect(text.body).toContain('Half price wings tonight.');
        expect(text.body).toContain(s.rest.name);
        expect(text.body).not.toContain('/go/');
      }
    ],
    [
      // The reward as it reads today: an invite promises, it never snapshotted.
      'referral-invite',
      'email',
      async (s) => {
        const mail = await lastEmail();
        expect(mail.text).toContain(`${ORIGIN}/r/${s.cust.referralCode}`);
        expect(mail.text).toContain('$5 off $15');
      }
    ],
    [
      'referral-reward',
      'email',
      async (s) => {
        const mail = await lastEmail();
        expect(mail.text).toContain(goLink(s));
        expect(mail.text).toContain('Alex');
        expect(mail.text).not.toContain('Alex Friend');
      }
    ]
  ])(
    're-sends a failed %s by %s as that message',
    async ([kind, channel, check], { email: _email }) => {
      const s = await makeFailedSend(kind, channel, {
        restaurant: { address: '12 Harbour Row, Portland, ME 04101' }
      });

      expect(await retry(s)).toEqual({ ok: true });
      await check(s);
    }
  );
});

describe('sendStopped', () => {
  it('permits a resend from a live or finished send, and stops anything else', () => {
    // An allowlist, so a status nobody has thought of yet stops a resend.
    expect(sendStopped('active', null)).toBe(false);
    expect(sendStopped('sending', 'running')).toBe(false);
    expect(sendStopped('sent', 'done')).toBe(false);
    expect(sendStopped('cancelled', null)).toBe(true);
    expect(sendStopped('sent', 'cancelled')).toBe(true);
    expect(sendStopped('draft', null)).toBe(true);
    expect(sendStopped('some-future-status', null)).toBe(true);
    expect(sendStopped('sending', 'some-future-run-status')).toBe(true);
  });
});
