import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { HOUR, ORIGIN } from '../../tests/support/clock';
import { findRow, messagesFor } from '../../tests/support/db';
import { EMAIL_THROTTLED } from '../../tests/support/providers';
import { clearRateLimit, exhaustRateLimit } from '../../tests/support/rate-limit';
import { makeBirthdayRestaurant } from '../../tests/support/scenes';
import {
  makeAutomation,
  makeCohort,
  makeCustomer,
  makeMessage,
  makeRestaurant,
  makeRun
} from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { campaignRun, customer, offer, offerItem } from './db/schema';
import { runBirthdays } from './birthdays';

/**
 * The daily birthday run: which day it is where the restaurant is, the run
 * that records the day, one offer a year, and the tick's limit. Which
 * channels a guest is sent on is eligibility.spec's.
 */

// 14:00 UTC is 10:00 in New York (past the 9am send hour) and 07:00 in Los Angeles (not).
const NOW = new Date('2026-07-30T14:00:00Z');
const LATER = new Date('2026-07-30T18:00:00Z');
// A small limit passed in rather than the real one: any number proves it is honoured.
const LIMIT = 3;

const run = (now = NOW, opts: Parameters<typeof runBirthdays>[2] = {}) =>
  runBirthdays(ORIGIN, now, opts);

const sentTo = (sendEmail: { mock: { calls: unknown[][] } }) =>
  sendEmail.mock.calls.map(([to]) => to);

describe('the birthday run', () => {
  test('mails a guest whose birthday is today, once, and leaves every other day alone', async ({
    email
  }) => {
    const b = await makeBirthdayRestaurant();
    const guest = await b.celebrant();
    await makeCustomer(b.rest.id, { birthdayMonth: 7, birthdayDay: 31 });
    await makeCustomer(b.rest.id, { birthdayMonth: null, birthdayDay: null });

    expect(await run()).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(sentTo(email.sendEmail)).toEqual([guest.email]);
  });

  test('does not send again on a second tick the same day', async ({ email }) => {
    // Only `run_key` stops a second run for the same date once the first finished.
    const b = await makeBirthdayRestaurant();
    await b.celebrant();

    await run();
    expect(await run(LATER)).toMatchObject({ due: 0, sent: 0 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('waits until 9am where the restaurant is', async ({ email }) => {
    const b = await makeBirthdayRestaurant({ restaurant: { timezone: 'America/Los_Angeles' } });
    await b.celebrant();

    expect(await run()).toMatchObject({ due: 0, sent: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
    // Five hours later it is 12:00 there.
    expect(await run(new Date('2026-07-30T19:00:00Z'))).toMatchObject({ due: 1, sent: 1 });
  });

  test('sends nothing while the automation is switched off', async ({ email }) => {
    const b = await makeBirthdayRestaurant({ campaign: { status: 'draft' } });
    await b.celebrant();

    expect(await run()).toMatchObject({ due: 0, sent: 0 });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('issues one offer against the day’s run, cited by both of the guest’s messages', async ({
    db,
    sms: _sms
  }) => {
    const b = await makeBirthdayRestaurant({ campaign: { channels: 'both' } });
    const guest = await b.celebrant({ smsConsentAt: new Date() });

    expect(await run()).toMatchObject({ sent: 1, sentSms: 1 });

    const [issued] = await db.select().from(offer).where(eq(offer.customerId, guest.id));
    const gifts = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gifts.map((g) => g.templateId)).toEqual([b.template.id]);
    // Keyed to the run, which is what stops next year's offer colliding with this one.
    expect(await findRow(campaignRun, issued.runId!)).toMatchObject({
      runKey: '2026-07-30',
      status: 'done'
    });
    const rows = await messagesFor({ customerId: guest.id });
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    expect(new Set(rows.map((r) => r.offerId))).toEqual(new Set([issued.id]));
  });

  test('sends the first active offer of the set, as the owner’s page lists it', async ({ db }) => {
    const rest = await makeRestaurant({ timezone: 'America/New_York' });
    const { templates } = await makeAutomation(rest.id, 'birthday', {}, [
      { description: 'Retired treat', retiredAt: new Date() },
      { description: 'First active treat' },
      { description: 'Later treat' }
    ]);
    const guest = await makeCustomer(rest.id, { birthdayMonth: 7, birthdayDay: 30 });

    await run();

    const [issued] = await db.select().from(offer).where(eq(offer.customerId, guest.id));
    const gifts = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gifts.map((g) => g.templateId)).toEqual([templates[1].id]);
  });
});

describe('resuming a day', () => {
  test('finishes a day a dead tick left half-done', async ({ email }) => {
    // A run left `running` under today's key is resumed, not read as "today is taken".
    const b = await makeBirthdayRestaurant();
    const reached = await b.celebrant();
    const stranded = await b.celebrant();
    const today = await makeRun(b.campaign.id, { plannedRecipients: 2, runKey: '2026-07-30' });
    await makeMessage({
      restaurantId: b.rest.id,
      customerId: reached.id,
      campaignId: b.campaign.id,
      runId: today.id,
      recipient: reached.email
    });

    expect(await run(LATER)).toMatchObject({ sent: 1 });
    expect(sentTo(email.sendEmail)).toEqual([stranded.email]);
    expect((await findRow(campaignRun, today.id)).status).toBe('done');
  });

  test('gives the claim back when Resend throttles, and mails the guest next tick', async ({
    email
  }) => {
    // Settled as `failed`, the claim would be satisfied for good.
    const b = await makeBirthdayRestaurant();
    const guest = await b.celebrant();
    email.sendEmail.mockResolvedValueOnce(EMAIL_THROTTLED);

    expect(await run()).toMatchObject({ sent: 0, failed: 0, stopped: true });
    expect(await messagesFor({ customerId: guest.id })).toEqual([]);

    expect(await run(LATER)).toMatchObject({ sent: 1 });
  });

  test('does not re-touch a guest it already reached when the run is reopened', async ({
    db,
    email
  }) => {
    const b = await makeBirthdayRestaurant();
    const guest = await b.celebrant();
    await run();
    await db.update(offer).set({ clickedAt: new Date() }).where(eq(offer.customerId, guest.id));
    // Reopened, as a tick cut off mid-send would have left it.
    await db
      .update(campaignRun)
      .set({ status: 'running' })
      .where(eq(campaignRun.campaignId, b.campaign.id));

    expect(await run(LATER)).toMatchObject({ sent: 0, errors: 0 });
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('does not let an overlapping tick close a run still being sent', async ({ db, email }) => {
    // Regression, e8cf6138: the overlapping tick finds every guest claimed or
    // in flight and sends nothing; it must not mark the day done while the
    // first is still mid-list. It runs inside the first tick's first send.
    const b = await makeBirthdayRestaurant();
    for (let i = 0; i < 3; i++) await b.celebrant();
    let statusDuring: string | undefined;
    email.sendEmail.mockImplementationOnce(async () => {
      await run();
      statusDuring = (
        await db.select().from(campaignRun).where(eq(campaignRun.campaignId, b.campaign.id))
      )[0].status;
      return { ok: true, id: 're_first' };
    });

    await run();

    expect(statusDuring).toBe('running');
    const [after] = await db
      .select()
      .from(campaignRun)
      .where(eq(campaignRun.campaignId, b.campaign.id));
    expect(after.status).toBe('done');
    // Each guest once: the nested tick took the ones the first had not reached.
    expect(new Set(sentTo(email.sendEmail)).size).toBe(3);
    expect(email.sendEmail).toHaveBeenCalledTimes(3);
  });
});

describe('the tick’s limit', () => {
  test('stops at its limit and carries on next tick', async ({ email }) => {
    const b = await makeBirthdayRestaurant();
    await makeCohort(
      { restaurantId: b.rest.id },
      { n: LIMIT + 2, customer: { birthdayMonth: 7, birthdayDay: 30 } }
    );

    expect(await run(NOW, { limit: LIMIT })).toMatchObject({ sent: LIMIT, stopped: true });
    expect(await run(LATER, { limit: LIMIT })).toMatchObject({ sent: 2, stopped: false });
    expect(new Set(sentTo(email.sendEmail)).size).toBe(LIMIT + 2);
  });

  test('counts guests against it, not messages', async ({ sms: _sms }) => {
    const b = await makeBirthdayRestaurant({ campaign: { channels: 'both' } });
    await makeCohort(
      { restaurantId: b.rest.id },
      { n: LIMIT + 1, customer: { birthdayMonth: 7, birthdayDay: 30, smsConsentAt: new Date() } }
    );

    expect(await run(NOW, { limit: LIMIT })).toMatchObject({
      sent: LIMIT,
      sentSms: LIMIT,
      stopped: true
    });
  });

  test('counts attempts against it, not successes', async ({ email }) => {
    // Regression, #148: the limit bounds subrequests, and a guest costs the same
    // whether the send lands or throws; counting `sent + failed` counted nothing.
    for (let r = 0; r < 2; r++) {
      const b = await makeBirthdayRestaurant();
      await makeCohort(
        { restaurantId: b.rest.id },
        { n: LIMIT, customer: { birthdayMonth: 7, birthdayDay: 30 } }
      );
    }
    // A throw, not `{ ok: false }`: neither `sent` nor `failed` counts it.
    email.sendEmail.mockRejectedValue(new Error('socket hang up'));

    const summary = await run(NOW, { limit: LIMIT });

    expect(email.sendEmail).toHaveBeenCalledTimes(LIMIT);
    expect(summary.stopped).toBe(true);
  });

  test('does not let texts the day’s budget refused hold the limit against email', async ({
    email,
    sms
  }) => {
    // Regression, #148: the oldest guests were mailed and are owed only their
    // text. With the spend gone they leave the selection, and the younger
    // guest's mail goes.
    const b = await makeBirthdayRestaurant({ campaign: { channels: 'both' } });
    const today = await makeRun(b.campaign.id, { runKey: '2026-07-30', plannedRecipients: 4 });
    const { customers: mailed } = await makeCohort(
      { restaurantId: b.rest.id },
      {
        n: LIMIT,
        customer: {
          birthdayMonth: 7,
          birthdayDay: 30,
          smsConsentAt: new Date(),
          createdAt: new Date('2026-01-01')
        }
      }
    );
    for (const guest of mailed) {
      await makeMessage({
        restaurantId: b.rest.id,
        customerId: guest.id,
        campaignId: b.campaign.id,
        runId: today.id,
        recipient: guest.email
      });
    }
    const younger = await b.celebrant({ smsConsentAt: new Date() });
    await exhaustRateLimit('sms:global');

    expect(await run(NOW, { limit: LIMIT })).toMatchObject({
      sent: 1,
      sentSms: 0,
      smsBudgetExhausted: true
    });
    expect(sentTo(email.sendEmail)).toEqual([younger.email]);
    expect(sms.sendSms).not.toHaveBeenCalled();
  });
});

describe('one offer a year', () => {
  test('gives one offer a year even if the birthday moves', async ({ db, email }) => {
    // Regression, 63f614a0: the anti-join is keyed on the year, not the day's
    // run. Written directly: the signup form is fill-once, so this is an admin edit.
    const b = await makeBirthdayRestaurant();
    const guest = await b.celebrant();

    await run();
    await db.update(customer).set({ birthdayDay: 31 }).where(eq(customer.id, guest.id));

    expect(await run(new Date('2026-07-31T14:00:00Z'))).toMatchObject({ sent: 0 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(await db.select().from(offer).where(eq(offer.customerId, guest.id))).toHaveLength(1);
  });

  test('comes back the following year', async ({ email }) => {
    // Regression, 63f614a0: 2027 must not be excluded by 2026's send.
    const b = await makeBirthdayRestaurant();
    const guest = await b.celebrant();

    await run();
    expect(await run(new Date('2027-07-30T14:00:00Z'))).toMatchObject({ sent: 1 });
    expect(sentTo(email.sendEmail)).toEqual([guest.email, guest.email]);
  });

  test('reaches a Feb 29 birthday, which has no year to be invalid in', async ({ email }) => {
    // Since the feature landed, cf66f4b3: the date is matched by month and day alone.
    const b = await makeBirthdayRestaurant({ birthday: { month: 2, day: 29 } });
    const guest = await b.celebrant();

    expect(await run(new Date('2028-02-29T14:00:00Z'))).toMatchObject({ due: 1, sent: 1 });
    expect(sentTo(email.sendEmail)).toEqual([guest.email]);
  });

  test('comes back an hour later for a text the day’s budget refused', async ({
    email,
    sms: _sms
  }) => {
    // Regression, 22f0c634: the year's anti-join is per channel. Keyed on the
    // email row alone, this guest would never be texted and the run never close.
    const b = await makeBirthdayRestaurant({ campaign: { channels: 'both' } });
    const guest = await b.celebrant({ smsConsentAt: new Date() });
    await exhaustRateLimit('sms:global');

    expect(await run()).toMatchObject({ sent: 1, sentSms: 0 });
    // Charged before the claim, so the refusal wrote nothing.
    expect((await messagesFor({ customerId: guest.id })).map((r) => r.channel)).toEqual(['email']);

    await clearRateLimit('sms:global');
    expect(await run(new Date(+NOW + HOUR))).toMatchObject({ sent: 0, sentSms: 1 });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect((await messagesFor({ customerId: guest.id })).map((r) => r.channel).sort()).toEqual([
      'email',
      'sms'
    ]);
  });

  test('opens no run for a text-only automation where Twilio is not configured', async ({
    db,
    sms
  }) => {
    const b = await makeBirthdayRestaurant({ campaign: { channels: 'sms' } });
    await b.celebrant({ smsConsentAt: new Date() });
    sms.isSmsConfigured.mockReturnValue(false);

    expect(await run()).toMatchObject({ due: 0, errors: 0 });
    expect(await run()).toMatchObject({ due: 0, errors: 0 });
    expect(await db.select().from(campaignRun)).toEqual([]);
  });
});
