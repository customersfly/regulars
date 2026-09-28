import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { ago, DAY, HOUR, ORIGIN } from '../../tests/support/clock';
import { messagesFor } from '../../tests/support/db';
import { virtuallyPaced } from '../../tests/support/pacing';
import { EMAIL_THROTTLED, lastEmail, lastSms, SMS_THROTTLED } from '../../tests/support/providers';
import { exhaustRateLimit, rateLimitCounts } from '../../tests/support/rate-limit';
import { makeProgramme } from '../../tests/support/scenes';
import {
  makeAutomation,
  makeBroadcast,
  makeCohort,
  makeCustomer,
  makeMessage,
  makeOffer,
  makePartner,
  makeReferral,
  makeRestaurant,
  makeSignupRestaurant,
  makeWelcomedGuest,
  makeWelcomedOffer
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { campaignRun, offer } from './db/schema';
import { SEQUENCE_GAP_MS as GAP } from './delivery';
import { runSequence } from './sequence';
import { AGE_OUT_BAND_MS, countAgedOut, countOwedTexts, STAGES } from './stages';

/**
 * The hourly pass: the follow-up stages (`STAGES`) and the order and clock
 * they share. What a provider's answer means is delivery.spec's; which
 * channels each kind of guest is sent on, eligibility.spec's.
 */

// Noon in New York, the seeded restaurants' zone: invites only go out in the daytime there.
const NOW = new Date('2026-07-22T16:00:00Z');
/** The instant `ms` before NOW. */
const at = (ms: number) => ago(ms, NOW);
/** A page small enough that a page boundary needs few rows. */
const PAGE = 3;

const run = (opts: Parameters<typeof runSequence>[2] = {}, now = NOW) =>
  runSequence(ORIGIN, now, opts);

type Scene = Parameters<typeof makeWelcomedGuest>;
type Guest = NonNullable<Scene[1]>;
const consented: Guest = { smsConsentAt: new Date() };

/** A welcome offer, issued four and a half days before NOW (a reminder is due) unless told otherwise. */
function welcomeOffer(
  over: Parameters<typeof makeWelcomedOffer>[0] = {},
  restaurant: Scene[0] = {},
  guest: Guest = {},
  welcome: Scene[2] = {}
) {
  return makeWelcomedOffer({ issuedAt: at(4.5 * DAY), ...over }, restaurant, guest, welcome);
}

/** Offers inside the review request's window: used a day and a half ago. */
const reviewable = { issuedAt: at(6 * DAY), clickedAt: at(1.5 * DAY) };

/** A guest of `scope` who used their welcome gift in store `usedAgo` before NOW. */
async function usedGift(
  scope: { rest: { id: string }; welcome: { id: string } },
  usedAgo: number,
  cust: Guest = {}
) {
  const guest = await makeCustomer(scope.rest.id, cust);
  const off = await makeOffer(
    { restaurantId: scope.rest.id, customerId: guest.id, campaignId: scope.welcome.id },
    { issuedAt: at(usedAgo + DAY), redeemedAt: at(usedAgo) }
  );
  return { guest, off };
}

describe('the reminder stage', () => {
  test.for([
    // The window opens four days after issue...
    ['waits until four days after the offer', 4 * DAY - HOUR, 0],
    ['reminds just past four days after the offer', 4 * DAY + HOUR, 1],
    // ...and is three days deep, so a large cohort drains over several ticks...
    ['still reminds six and a half days after, the pass days behind', 6.5 * DAY, 1],
    // ...and bounded below, so the first run after an outage sends three days' worth at most.
    ['gives up just past seven days after the offer', 7 * DAY + HOUR, 0]
  ] as const)('%s', async ([, age, sent], { email }) => {
    const { cust } = await welcomeOffer({ issuedAt: at(age) });

    const { reminders } = await run();

    expect(reminders).toMatchObject({ due: sent, sent });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual(sent ? [cust.email] : []);
  });

  test.for([
    ['redeemed it in store', 'redeemedAt'],
    ['used the link', 'clickedAt']
  ] as const)('leaves an offer alone once the guest has %s', async ([, door], { email }) => {
    // Half a day ago: too recent for the review request, so nothing is selected at all.
    await welcomeOffer({ [door]: at(12 * HOUR) });

    const { reminders, reviewRequests } = await run();

    expect(reminders.due).toBe(0);
    expect(reviewRequests.due).toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('reminds a birthday offer on that automation’s own reminder channels', async ({ sms }) => {
    // One restaurant per setting, so both directions are pinned: a filter that
    // scoped the text arm to welcome offers would pass 'email' and fail 'both'.
    const birthdayGuest = async (reminderChannels: string) => {
      const rest = await makeRestaurant();
      const cust = await makeCustomer(rest.id, consented);
      const { campaign } = await makeAutomation(rest.id, 'birthday', { reminderChannels });
      await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: campaign.id },
        { issuedAt: at(4.5 * DAY) }
      );
      return cust;
    };
    await birthdayGuest('email');
    const texted = await birthdayGuest('both');

    const { reminders } = await run();

    expect(reminders).toMatchObject({ sent: 2, sentSms: 1 });
    expect(sms.sendSms.mock.calls.map(([to]) => to)).toEqual([texted.phone]);
  });
});

describe('which offers get follow-ups at all', () => {
  test.for([
    ['reminder', 'broadcast'],
    ['review-request', 'broadcast'],
    ['review-request', 'birthday']
  ] as const)('sends no %s about a %s offer', async ([kind, type], { email, sms }) => {
    // Inside the window and reachable on both channels; the stage's `follows` is what excludes.
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id, consented);
    const campaign =
      type === 'broadcast'
        ? await makeBroadcast(rest.id, { status: 'sent', channels: 'both' })
        : (
            await makeAutomation(rest.id, 'birthday', {
              reminderChannels: 'both',
              reviewChannels: 'both'
            })
          ).campaign;
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: campaign.id },
      kind === 'reminder' ? { issuedAt: at(4.5 * DAY) } : reviewable
    );

    const summary = await run();

    expect(summary[kind === 'reminder' ? 'reminders' : 'reviewRequests'].due).toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await messagesFor({ offerId: off.id })).toEqual([]);
  });
});

describe('the review request', () => {
  test.for([
    ['waits a day after the guest used their link', { clickedAt: at(2 * HOUR) }, 0],
    ['asks a day after the guest used their link', { clickedAt: at(DAY + HOUR) }, 1],
    ['asks a day after an in-store redemption just the same', { redeemedAt: at(DAY + HOUR) }, 1],
    ['gives up once the visit is three days old', { clickedAt: at(3 * DAY + HOUR) }, 0]
  ] as const)('%s', async ([, used, sent], { email }) => {
    await welcomeOffer({ issuedAt: at(6 * DAY), ...used });

    const { reviewRequests } = await run();

    expect(reviewRequests).toMatchObject({ due: sent, sent });
    expect(email.sendEmail).toHaveBeenCalledTimes(sent);
  });

  test('anchors on the earlier signal, so a guest who did both is asked once', async ({
    email
  }) => {
    // The window opened on the earlier signal and has closed; the later one
    // must not re-open it. The select must not even offer the row.
    await welcomeOffer({
      issuedAt: at(8 * DAY),
      clickedAt: at(5 * DAY),
      redeemedAt: at(1.5 * DAY)
    });
    await welcomeOffer({
      issuedAt: at(8 * DAY),
      redeemedAt: at(5 * DAY),
      clickedAt: at(1.5 * DAY)
    });
    // And when the earlier signal is inside the window, the guest is asked once.
    const { cust } = await welcomeOffer({
      issuedAt: at(6 * DAY),
      clickedAt: at(1.5 * DAY),
      redeemedAt: at(2 * HOUR)
    });

    const { reviewRequests } = await run();

    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual([cust.email]);
  });

  test('skips a restaurant with no review link to send them to, which is not an error', async ({
    email
  }) => {
    await welcomeOffer(reviewable, { googleReviewUrl: null });

    const { reviewRequests } = await run();

    expect(reviewRequests).toMatchObject({ due: 0, errors: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('the referral invite', () => {
  it('closes its window exactly where the review request opens', () => {
    // So no pass owes a guest both. See docs/decisions.md, "The referral invite
    // ends where the review request begins".
    const invite = STAGES['referral-invite'].window(NOW);
    const review = STAGES['review-request'].window(NOW);
    expect(invite.from).toEqual(review.to);
  });

  test.for([
    // One pass owes a guest the invite or the review request, never both.
    [
      'still invites a guest who used their gift twenty hours ago, the pass hours behind',
      20 * HOUR,
      { invites: 1, reviews: 0 }
    ],
    [
      'asks a guest the pass never reached in their first day for the review instead',
      DAY + HOUR,
      { invites: 0, reviews: 1 }
    ]
  ] as const)('%s', async ([, usedAgo, owed], { email: _email }) => {
    const p = await makeProgramme({ now: NOW });
    await usedGift(p, usedAgo);

    const { referralInvites, reviewRequests } = await run();

    expect(referralInvites.sent).toBe(owed.invites);
    expect(reviewRequests.sent).toBe(owed.reviews);
  });

  test('invites an hour after the visit, under the programme, then asks for the review a day on', async ({
    email: _email
  }) => {
    const p = await makeProgramme({ now: NOW });
    const { off } = await usedGift(p, 0.5 * HOUR);

    expect((await run()).referralInvites.due).toBe(0);

    // The next hourly pass: an hour and a half after the visit.
    const onTime = await run({}, new Date(+NOW + HOUR));
    expect(onTime.referralInvites).toMatchObject({ due: 1, sent: 1 });
    // Ledgered about the welcome offer, under the programme: its figures and its off switch.
    expect(await messagesFor({ offerId: off.id })).toMatchObject([
      { kind: 'referral-invite', campaignId: p.referral.id }
    ]);

    const nextDay = await run({}, new Date(+NOW + 1.5 * DAY));
    expect(nextDay).toMatchObject({ referralInvites: { due: 0 }, reviewRequests: { sent: 1 } });
  });

  test('holds an invite overnight rather than texting after a late dinner', async ({
    sms: _sms
  }) => {
    const p = await makeProgramme({ referral: { channels: 'both' }, now: NOW });
    // Used their gift at 8pm in New York, eight hours after NOW.
    await usedGift(p, -8 * HOUR, consented);

    // 9:30pm the same evening, an hour and a half after the visit; then 8:07am.
    expect((await run({}, new Date('2026-07-23T01:30:00Z'))).referralInvites.due).toBe(0);
    expect((await run({}, new Date('2026-07-23T12:07:00Z'))).referralInvites.due).toBe(0);
    // 9:07am: the first pass of the morning sends it.
    const morning = await run({}, new Date('2026-07-23T13:07:00Z'));
    expect(morning.referralInvites).toMatchObject({ sent: 1, sentSms: 1 });
  });

  test('judges daytime by the restaurant’s own clock', async ({ email }) => {
    // Noon in New York is 1am the next day in Tokyo.
    const p = await makeProgramme({ restaurant: { timezone: 'Asia/Tokyo' }, now: NOW });
    await usedGift(p, 2 * HOUR);

    expect((await run()).referralInvites.due).toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('carries the guest’s own link and the reward, by email and by text', async ({
    sms: _sms
  }) => {
    const p = await makeProgramme({ referral: { channels: 'both' }, now: NOW });
    const { guest } = await usedGift(p, 2 * HOUR, consented);

    const { referralInvites } = await run();

    expect(referralInvites).toMatchObject({ sent: 1, sentSms: 1 });
    const mail = await lastEmail();
    expect(mail.text).toContain(`${ORIGIN}/r/${guest.referralCode}`);
    expect(mail.text).toContain(p.template.description);
    const text = await lastSms();
    expect(text.body).toContain(`${ORIGIN}/r/${guest.referralCode}`);
    // The carrier's opt-out wording is a contract.
    expect(text.body).toContain('Reply STOP to opt out');
  });

  test('never invites a guest who joined through a partner code', async ({ email: _email }) => {
    const p = await makeProgramme({ now: NOW });
    const partner = await makePartner(p.rest.id);
    await usedGift(p, 2 * HOUR, { partnerId: partner.id });
    await usedGift(p, 2 * DAY, { partnerId: partner.id });

    const { referralInvites, reviewRequests } = await run();

    expect(referralInvites.due).toBe(0);
    // The review request does not care how they joined.
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });

  test.for([
    ['is switched off', () => makeProgramme({ referral: { status: 'draft' }, now: NOW })],
    ['was never set up', () => makeSignupRestaurant()],
    [
      'has no reward left to promise',
      async () => {
        const scope = await makeSignupRestaurant();
        await makeReferral(scope.rest.id, {}, [{ retiredAt: new Date() }]);
        return scope;
      }
    ]
  ] as const)(
    'invites nobody at a restaurant whose programme %s, and still asks for reviews',
    async ([, scene], { email: _email }) => {
      const scope = await scene();
      await usedGift(scope, 2 * HOUR);
      await usedGift(scope, 2 * DAY);

      const { referralInvites, reviewRequests } = await run();

      expect(referralInvites.due).toBe(0);
      expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
    }
  );

  test('still invites at a restaurant with no review link', async ({ email: _email }) => {
    const p = await makeProgramme({ restaurant: { googleReviewUrl: null }, now: NOW });
    await usedGift(p, 2 * HOUR);
    await usedGift(p, 2 * DAY);

    const { referralInvites, reviewRequests } = await run();

    expect(referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(reviewRequests.due).toBe(0);
  });

  test('invites a referred friend too, so the programme chains', async ({ email }) => {
    const p = await makeProgramme({ now: NOW });
    const { guest: friend } = await usedGift(p, 2 * HOUR, { referredByCustomerId: p.referrer.id });

    expect((await run()).referralInvites).toMatchObject({ due: 1, sent: 1 });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toContain(friend.email);
  });
});

describe('claims and repeats', () => {
  test('mails nobody twice, and leaves a failed reminder to the admin', async ({ email }) => {
    // Any row is a claim, a failed one included: that guest belongs to the retry worklist.
    await welcomeOffer();
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'mailbox full' });
    expect((await run()).reminders.failed).toBe(1);

    expect((await run()).reminders.due).toBe(0);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('gives a throttled email back and stops asking Resend for the rest of the pass', async ({
    email
  }) => {
    // Resend declining on our limits sent nothing: the reminder is still owed,
    // and the account is behind the same limit for every other guest.
    const first = await welcomeOffer();
    await welcomeOffer({ issuedAt: at(4.6 * DAY) });
    email.sendEmail.mockResolvedValue(EMAIL_THROTTLED);

    expect((await run()).reminders).toMatchObject({ sent: 0, throttled: true });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await messagesFor({ restaurantId: first.rest.id })).toEqual([]);

    email.sendEmail.mockResolvedValue({ ok: true, id: 're_later' });
    expect((await run()).reminders.sent).toBe(2);
  });

  test('settles a reminder skipped when its offer is used between the select and the send', async ({
    email,
    db
  }) => {
    // Regression, bfe19caf: the batch is read once, so a click mid-batch must be re-checked.
    // Oldest first: the 4.6-day offer goes first while the 4.4-day one is still queued.
    const earlier = await welcomeOffer({ issuedAt: at(4.6 * DAY) });
    const queued = await welcomeOffer({ issuedAt: at(4.4 * DAY) });
    email.sendEmail.mockImplementation(async () => {
      await db.update(offer).set({ clickedAt: NOW }).where(eq(offer.id, queued.off.id));
      return { ok: true, id: 're_first' };
    });

    const { reminders } = await run();

    expect(reminders).toMatchObject({ due: 2, sent: 1, skipped: 1 });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual([earlier.cust.email]);
    expect(await messagesFor({ offerId: queued.off.id })).toMatchObject([{ status: 'skipped' }]);
  });

  test('comes back for a text whose email already went out', async ({ email }) => {
    // Regression, 22f0c634: selection is per channel; keyed on the email row alone, the text never happens.
    const { rest, cust, off } = await welcomeOffer({}, {}, consented, { reminderChannels: 'both' });
    await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
      { kind: 'reminder', channel: 'email', status: 'sent' }
    );

    expect((await run()).reminders).toMatchObject({ due: 1, sent: 0, sentSms: 1 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('refunds the text’s budget when another pass takes its claim first', async ({
    email,
    sms
  }) => {
    // Regression, f759b2c6: selected owing both, the text's claim is taken by an
    // overlapping pass while this one sends the email. The tokens bought no send.
    const { rest, cust, off } = await welcomeOffer({}, {}, consented, { reminderChannels: 'both' });
    email.sendEmail.mockImplementationOnce(async () => {
      await makeMessage(
        { restaurantId: rest.id, customerId: cust.id, campaignId: off.campaignId, offerId: off.id },
        { kind: 'reminder', channel: 'sms', status: 'pending', recipient: cust.phone }
      );
      return { ok: true, id: 're_1' };
    });

    expect((await run()).reminders).toMatchObject({ sent: 1, sentSms: 0 });
    expect(sms.sendSms).not.toHaveBeenCalled();
    const spend = await rateLimitCounts('sms:');
    expect(spend.get(`sms:rest:${rest.id}`)).toBe(0);
    expect(spend.get('sms:global')).toBe(0);
  });

  test('does not start a leg the clock has no room for', async ({ sms }) => {
    // Regression, 72e1b2c9: decided per leg against the pacer's next slot. The
    // text would start as the pass ends, so it is left owed rather than claimed.
    virtuallyPaced();
    const { off } = await welcomeOffer({}, {}, consented, { reminderChannels: 'both' });

    expect((await run({ deadlineMs: GAP })).reminders).toMatchObject({
      sent: 1,
      sentSms: 0,
      stopped: true
    });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect((await messagesFor({ offerId: off.id })).map((r) => r.channel)).toEqual(['email']);

    expect((await run()).reminders).toMatchObject({ sent: 0, sentSms: 1 });
  });

  test('texts nothing, and spends nothing, where Twilio is not configured', async ({ sms }) => {
    // Every preview. Checked before the budget, so a deployment that cannot
    // text never spends a restaurant's day proving it.
    await welcomeOffer({}, {}, consented, { reminderChannels: 'both' });
    sms.isSmsConfigured.mockReturnValue(false);

    expect((await run()).reminders).toMatchObject({ sent: 1, sentSms: 0, stopped: false });
    expect((await rateLimitCounts('sms:')).size).toBe(0);
  });
});

describe('text debt the pass cannot pay', () => {
  /** A restaurant whose `n` oldest reminders are owed a text, on `reminderChannels`. */
  async function texter(n: number, reminderChannels: string) {
    const { rest, welcome } = await makeSignupRestaurant({}, { reminderChannels });
    // Older than anything below, so they head every page.
    await makeCohort(
      { restaurantId: rest.id, campaignId: welcome.id },
      { n, customer: consented, offer: { issuedAt: at(6 * DAY) } }
    );
  }

  test('does not let a page of texts the budget refused hold the page against email', async ({
    email,
    sms
  }) => {
    // Regression, e7189e96: refused before the claim, the page claims nothing,
    // and the no-progress stop ended the stage before the email behind it.
    await texter(PAGE, 'sms');
    const mailer = await welcomeOffer();
    await exhaustRateLimit('sms:global');

    expect((await run({ page: PAGE })).reminders.sent).toBe(1);
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toEqual([mailer.cust.email]);
    expect(sms.sendSms).not.toHaveBeenCalled();
  });

  test('does not let a full page of throttled texts hold the page against email', async ({
    email,
    sms
  }) => {
    // Regression, e7189e96: the debt has to leave the query, not just the send.
    await texter(PAGE, 'both');
    const mailer = await welcomeOffer();
    sms.sendSms.mockResolvedValue(SMS_THROTTLED);

    const { reminders } = await run({ page: PAGE });

    expect(reminders).toMatchObject({ sent: PAGE + 1, throttled: true });
    expect(email.sendEmail.mock.calls.map(([to]) => to)).toContain(mailer.cust.email);
    // One refused text is enough: the rows on this page stop asking Twilio too.
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
  });

  test('does not let one restaurant’s throttle truncate another’s emails', async ({
    email,
    sms
  }) => {
    // Regression, 13bc221c: the stop keys on page progress, not on the pass's throttle flag.
    await texter(1, 'both');
    const { rest, welcome } = await makeSignupRestaurant();
    await makeCohort(
      { restaurantId: rest.id, campaignId: welcome.id },
      { n: PAGE + 2, offer: { issuedAt: at(4.5 * DAY) } }
    );
    sms.sendSms.mockResolvedValue(SMS_THROTTLED);

    expect((await run({ page: PAGE })).reminders.sent).toBe(PAGE + 3);
    expect(email.sendEmail).toHaveBeenCalledTimes(PAGE + 3);
    expect(sms.sendSms).toHaveBeenCalledTimes(1);
  });
});

describe('the pass budget', () => {
  test('drains a cohort larger than a page in one pass', async ({ email }) => {
    // Regression, 7b09ba75: one page an hour could never keep up with a cohort.
    const { rest, welcome } = await makeSignupRestaurant();
    await makeCohort(
      { restaurantId: rest.id, campaignId: welcome.id },
      { n: PAGE + 2, offer: { issuedAt: at(4.5 * DAY) } }
    );

    expect((await run({ page: PAGE })).reminders).toMatchObject({ sent: PAGE + 2, stopped: false });
    expect(email.sendEmail).toHaveBeenCalledTimes(PAGE + 2);
    expect((await run({ page: PAGE })).reminders.due).toBe(0);
  });

  test('stops on its clock and picks up where it left off', async ({ email }) => {
    // Two sends' worth of clock: the third would start as the pass ends.
    virtuallyPaced();
    const { rest, welcome } = await makeSignupRestaurant();
    await makeCohort(
      { restaurantId: rest.id, campaignId: welcome.id },
      { n: 3, offer: { issuedAt: at(4.5 * DAY) } }
    );

    expect((await run({ deadlineMs: 2 * GAP })).reminders).toMatchObject({
      sent: 2,
      stopped: true
    });
    expect((await run()).reminders).toMatchObject({ sent: 1, stopped: false });
    expect(new Set(email.sendEmail.mock.calls.map(([to]) => to)).size).toBe(3);
  });

  test('claims nothing at all when the deadline has already passed', async ({ email }) => {
    // Regression, 7b09ba75: a claim written and then abandoned would block that stage forever.
    await welcomeOffer();

    expect((await run({ deadlineMs: 0 })).reminders).toMatchObject({
      claimed: 0,
      sent: 0,
      stopped: true
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect((await run()).reminders.sent).toBe(1);
  });

  test('gives the referral rewards at most a quarter of the pass', async ({ db }) => {
    // Eight sends' worth of clock: the rewards' quarter is two sends, and the
    // third friend's run is not even taken. The reminder behind gets its turn.
    // Tokyo, where it is night: the friends' own invites wait for the morning.
    virtuallyPaced();
    const p = await makeProgramme({ restaurant: { timezone: 'Asia/Tokyo' }, now: NOW });
    for (let i = 0; i < 3; i++) await p.friendOf();
    const reminded = await makeCustomer(p.rest.id);
    await makeOffer(
      { restaurantId: p.rest.id, customerId: reminded.id, campaignId: p.welcome.id },
      { issuedAt: at(4.5 * DAY) }
    );

    const { rewards, reminders } = await run({ deadlineMs: 8 * GAP });

    expect(rewards).toMatchObject({ issued: 2, sent: 2, stopped: true });
    expect(await db.select().from(campaignRun)).toHaveLength(2);
    expect(reminders.sent).toBe(1);
  });

  test('spends the clock on invites before review requests', async ({ email: _email }) => {
    virtuallyPaced();
    const p = await makeProgramme({ now: NOW });
    await usedGift(p, 2 * HOUR);
    await usedGift(p, 2 * DAY);

    // Room for exactly one email in the whole pass.
    const { referralInvites, reviewRequests } = await run({ deadlineMs: GAP });

    expect(referralInvites.sent).toBe(1);
    expect(reviewRequests).toMatchObject({ sent: 0, stopped: true });
  });

  test('spends the clock on review requests before reminders', async ({ email: _email }) => {
    // The review window is two days, not three, so a reminder cohort must not go first.
    virtuallyPaced();
    const { rest, welcome } = await makeSignupRestaurant();
    await makeCohort(
      { restaurantId: rest.id, campaignId: welcome.id },
      { n: 4, offer: { issuedAt: at(4.5 * DAY) } }
    );
    await welcomeOffer(reviewable);

    const { reminders, reviewRequests } = await run({ deadlineMs: 2 * GAP });

    expect(reviewRequests.sent).toBe(1);
    expect(reminders).toMatchObject({ sent: 1, stopped: true });
  });

  test('holds a quarter of the clock back for reminders', async ({ email: _email }) => {
    // Eight sends' worth of clock, so the reserve is the last two: review
    // requests drain first and are cut off at six, reminders get the seventh
    // and eighth. Without the reserve a steady stream of reviews starves them.
    virtuallyPaced();
    const { rest, welcome } = await makeSignupRestaurant();
    const scope = { restaurantId: rest.id, campaignId: welcome.id };
    await makeCohort(scope, { n: 10, offer: reviewable });
    await makeCohort(scope, { n: 5, offer: { issuedAt: at(4.5 * DAY) } });

    const { reminders, reviewRequests } = await run({ deadlineMs: 8 * GAP });

    expect(reviewRequests).toMatchObject({ sent: 6, stopped: true });
    expect(reminders).toMatchObject({ sent: 2, stopped: true });
  });

  test('keeps a fault in the invite stage from costing the review requests their pass', async ({
    email: _email
  }) => {
    // Regression, aefa42b6 (#139): a time zone Postgres rejects throws inside
    // the invite's hours, mid-query; the fault stays in that part.
    const broken = await makeProgramme({ restaurant: { timezone: 'Not/AZone' }, now: NOW });
    await usedGift(broken, 2 * HOUR);
    await usedGift(await makeSignupRestaurant(), 2 * DAY);

    const { referralInvites, reviewRequests } = await run();

    expect(referralInvites.errors).toBe(1);
    expect(reviewRequests).toMatchObject({ due: 1, sent: 1 });
  });
});

describe('what leaves a window unsent', () => {
  const JUST_LOST = 7 * DAY + HOUR;

  test.for([
    [
      'counts a reminder just past its window',
      'reminder',
      1,
      () => welcomeOffer({ issuedAt: at(JUST_LOST) })
    ],
    [
      'does not count a reminder still inside it',
      'reminder',
      0,
      () => welcomeOffer({ issuedAt: at(6.5 * DAY) })
    ],
    [
      'does not count a reminder that left longer ago than the band',
      'reminder',
      0,
      () => welcomeOffer({ issuedAt: at(7 * DAY + AGE_OUT_BAND_MS + HOUR) })
    ],
    [
      'does not count a reminder that was sent',
      'reminder',
      0,
      async () => {
        const { rest, cust, off } = await welcomeOffer({ issuedAt: at(JUST_LOST) });
        await makeMessage(
          {
            restaurantId: rest.id,
            customerId: cust.id,
            campaignId: off.campaignId,
            offerId: off.id
          },
          { kind: 'reminder' }
        );
      }
    ],
    [
      'does not count a reminder the pass would never have sent',
      'reminder',
      0,
      async () => {
        // Every predicate the sender applies, applied here too.
        await welcomeOffer({ issuedAt: at(JUST_LOST) }, { isDemo: true });
        await welcomeOffer({ issuedAt: at(JUST_LOST) }, { pausedAt: NOW });
        await welcomeOffer({ issuedAt: at(JUST_LOST) }, {}, { emailOptedOutAt: NOW });
        await welcomeOffer({ issuedAt: at(JUST_LOST), clickedAt: at(4 * DAY) });
        const rest = await makeRestaurant();
        const blast = await makeBroadcast(rest.id, { status: 'sent' });
        const cust = await makeCustomer(rest.id);
        await makeOffer(
          { restaurantId: rest.id, customerId: cust.id, campaignId: blast.id },
          { issuedAt: at(JUST_LOST) }
        );
      }
    ],
    [
      'counts a review request past its window, and no reminder for it',
      'review-request',
      1,
      () => welcomeOffer({ issuedAt: at(6 * DAY), redeemedAt: at(3 * DAY + HOUR) })
    ],
    [
      'counts an invite past its window',
      'referral-invite',
      1,
      async () => usedGift(await makeProgramme({ now: NOW }), DAY + HOUR)
    ],
    [
      'does not count an invite still held for the morning',
      'referral-invite',
      0,
      async () => usedGift(await makeProgramme({ now: NOW }), 14 * HOUR)
    ]
  ] as const)('%s', async ([, kind, lost, scene], { db: _db }) => {
    await scene();
    expect(await countAgedOut(kind, NOW)).toBe(lost);
    if (kind === 'review-request') expect(await countAgedOut('reminder', NOW)).toBe(0);
  });

  test('takes a wider band when asked, which is what the admin page does', async ({ db: _db }) => {
    await welcomeOffer({ issuedAt: at(7.5 * DAY) });
    expect(await countAgedOut('reminder', NOW)).toBe(0);
    expect(await countAgedOut('reminder', NOW, DAY)).toBe(1);
  });

  test('reports the loss on the summary and warns once, and says nothing when nothing was lost', async ({
    email: _email
  }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const warned = () =>
      warn.mock.calls.map(([line]) => String(line)).filter((l) => l.includes('unsent'));
    try {
      await welcomeOffer();
      expect((await run()).reminders).toMatchObject({ sent: 1, agedOut: 0 });
      expect(warned()).toEqual([]);

      await welcomeOffer({ issuedAt: at(JUST_LOST) });
      const { reminders, reviewRequests } = await run();
      expect(reminders.agedOut).toBe(1);
      expect(reviewRequests.agedOut).toBe(0);
      expect(warned()).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  test('still counts a text nobody could send after a throttle', async ({ sms }) => {
    // Regression, db412290: the pass drops the text arm after a throttle; the
    // count must not reuse that state, or it subtracts exactly the losses worth reporting.
    const { rest, welcome } = await makeSignupRestaurant({}, { reminderChannels: 'sms' });
    const scope = { restaurantId: rest.id, campaignId: welcome.id };
    await makeCohort(scope, { n: 1, customer: consented, offer: { issuedAt: at(4.5 * DAY) } });
    await makeCohort(scope, { n: 1, customer: consented, offer: { issuedAt: at(JUST_LOST) } });
    sms.sendSms.mockResolvedValue(SMS_THROTTLED);

    const { reminders } = await run();

    expect(reminders).toMatchObject({ throttled: true, agedOut: 1 });
  });
});

describe('what a text switch says it would reach', () => {
  test('is what the pass then texts, stage by stage', async ({ db: _db }) => {
    // One `STAGES` record feeds both, so a confirmation counts exactly who
    // would be texted: the gates the pass applies are the count's too.
    const texts = { reminderChannels: 'both', reviewChannels: 'both' };
    const reminder = (restaurant: Parameters<typeof welcomeOffer>[1] = {}) =>
      welcomeOffer({}, restaurant, consented, texts);
    const review = (restaurant: Parameters<typeof welcomeOffer>[1] = {}) =>
      welcomeOffer(reviewable, restaurant, consented, texts);

    const failed = await reminder();
    // A text written in any state, a failed one included, is no longer owed.
    await makeMessage(
      {
        restaurantId: failed.rest.id,
        customerId: failed.cust.id,
        campaignId: failed.welcome.id,
        offerId: failed.off.id,
        recipient: failed.cust.phone
      },
      { kind: 'reminder', channel: 'sms', status: 'failed' }
    );
    const scenes = [
      { kind: 'reminder', scene: await reminder(), owed: 1 },
      { kind: 'review-request', scene: await review(), owed: 1 },
      { kind: 'reminder', scene: await reminder({ pausedAt: NOW }), owed: 0 },
      { kind: 'reminder', scene: await reminder({ isDemo: true }), owed: 0 },
      { kind: 'review-request', scene: await review({ isDemo: true }), owed: 0 },
      { kind: 'review-request', scene: await review({ googleReviewUrl: null }), owed: 0 },
      { kind: 'reminder', scene: failed, owed: 0 }
    ] as const;
    const count = (kind: 'reminder' | 'review-request', s: (typeof scenes)[number]['scene']) =>
      countOwedTexts(kind, { restaurantId: s.rest.id, campaignId: s.welcome.id }, NOW);

    const promised = await Promise.all(scenes.map(({ kind, scene }) => count(kind, scene)));
    expect(promised).toEqual(scenes.map(({ owed }) => owed));

    const { reminders, reviewRequests } = await run();

    const owedOn = (kind: string) =>
      scenes.filter((s) => s.kind === kind).reduce((n, s) => n + s.owed, 0);
    expect(reminders.sentSms).toBe(owedOn('reminder'));
    expect(reviewRequests.sentSms).toBe(owedOn('review-request'));
    // Once written, the guest is no longer counted.
    expect(await count('reminder', scenes[0].scene)).toBe(0);
  });
});
