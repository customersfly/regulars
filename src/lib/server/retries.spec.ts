import { asc, eq, like, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, smsSpy } from '../../tests/support/providers';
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
  makeWelcomedGuest,
  FIRST_PAGE
} from '../../tests/support/seed';
import { campaign, message, rateLimit } from './db/schema';
import { listFailedSends, retryMessage, type RetryFailure } from './retries';

const ORIGIN = 'https://test.local';

/** A restaurant with a welcome campaign, one guest, a live offer, and a failed send. */
async function failedWelcome(
  over: Parameters<typeof makeMessage>[1] = {},
  restOver: Parameters<typeof makeWelcomedGuest>[0] = {}
) {
  const { rest, welcome, template, cust } = await makeWelcomedGuest(restOver);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  const row = await makeMessage(
    {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id,
      offerId: off.id,
      recipient: cust.email
    },
    { status: 'failed', error: 'connection reset', ...over }
  );
  return { rest, welcome, template, cust, off, row };
}

async function reasonFor(restaurantId: string, messageId: string): Promise<RetryFailure | null> {
  const listed = await listFailedSends(restaurantId, FIRST_PAGE);
  return listed.rows.find((r) => r.id === messageId)?.blockedReason ?? null;
}

async function rowById(id: string) {
  const db = await testDb();
  const [row] = await db.select().from(message).where(eq(message.id, id));
  return row;
}

describe('listFailedSends', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('lists what failed and offers a retry when nothing blocks it', async () => {
    const { rest, row } = await failedWelcome();
    const listed = await listFailedSends(rest.id, FIRST_PAGE);

    expect(listed.total).toBe(1);
    expect(listed.rows[0]).toMatchObject({ id: row.id, blockedReason: null, attempts: 1 });
  });

  it('never lists a deliberate non-send', async () => {
    // `skipped` means the system decided not to send — the guest redeemed
    // before their reminder went out. Retrying would undo that decision.
    const { rest } = await failedWelcome({ status: 'skipped' });
    expect((await listFailedSends(rest.id, FIRST_PAGE)).total).toBe(0);
  });

  it('does not leak another restaurant’s failures', async () => {
    const { rest } = await failedWelcome();
    const other = await makeRestaurant();
    expect((await listFailedSends(other.id, FIRST_PAGE)).total).toBe(0);
  });

  it.each([
    [
      'paused',
      async () => {
        const s = await failedWelcome();
        const db = await testDb();
        await db.execute(sql`update "restaurant" set paused_at = now() where id = ${s.rest.id}`);
        return s;
      }
    ],
    [
      'opted-out',
      async () => {
        const s = await failedWelcome();
        const db = await testDb();
        await db.execute(
          sql`update "customer" set email_opted_out_at = now() where id = ${s.cust.id}`
        );
        return s;
      }
    ],
    [
      'offer-clicked',
      async () => {
        // The guest already used their ordering link, so re-sending the offer
        // message would nag someone who has already ordered.
        const s = await failedWelcome();
        const db = await testDb();
        await db.execute(sql`update "offer" set clicked_at = now() where id = ${s.off.id}`);
        return s;
      }
    ],
    [
      'offer-redeemed',
      async () => {
        // The other way a guest uses their gift: shown to staff at the
        // counter. Same rule, its own word, so the admin can see which.
        const s = await failedWelcome();
        const db = await testDb();
        await db.execute(sql`update "offer" set redeemed_at = now() where id = ${s.off.id}`);
        return s;
      }
    ]
  ])('greys the button out for %s', async (reason, setup) => {
    const s = await setup();
    expect(await reasonFor(s.rest.id, s.row.id)).toBe(reason);
    // ...and the action refuses too, so the list cannot promise what the
    // action would deny.
    expect(await retryMessage(s.rest.id, s.row.id, ORIGIN)).toEqual({ ok: false, reason });
  });

  it('greys out a review request whose restaurant lost its review link', async () => {
    const rest = await makeRestaurant({ googleReviewUrl: null });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed', kind: 'review-request' }
    );

    expect(await reasonFor(rest.id, row.id)).toBe('no-review-url');
  });

  it('greys out a review request for a link nobody has used', async () => {
    const { rest, row } = await failedWelcome({ kind: 'review-request' });
    expect(await reasonFor(rest.id, row.id)).toBe('offer-not-clicked');
  });

  it('greys out a text to a number we cannot dial', async () => {
    // Checked in the list, not only at send time — otherwise the button stays
    // lit forever on a row that can never succeed, and each click spends a
    // slice of the restaurant's daily SMS budget to rediscover that.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id, {
      phone: 'not a phone',
      smsConsentAt: new Date()
    });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed', channel: 'sms' }
    );

    expect(await reasonFor(rest.id, row.id)).toBe('bad-number');
  });

  it('greys out a text to a guest who never consented', async () => {
    const { rest, row } = await failedWelcome({ channel: 'sms' });
    // The seeded customer has no smsConsentAt: texting is opt-in.
    expect(await reasonFor(rest.id, row.id)).toBe('opted-out');
  });

  it.each([
    ['a cancelled campaign', { campaignStatus: 'cancelled', runStatus: 'running' }],
    ['a cancelled run', { campaignStatus: 'sending', runStatus: 'cancelled' }]
  ])('greys out a recipient of %s', async (_label, states) => {
    // Stopping a broadcast promises nobody else is emailed from it; the retry
    // button must honour the same promise the drain does.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: states.campaignStatus });
    const run = await makeRun(broadcast.id, { status: states.runStatus });
    const cust = await makeCustomer(rest.id);
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id, runId: run.id },
      { status: 'failed' }
    );

    expect(await reasonFor(rest.id, row.id)).toBe('cancelled');
  });

  it('still offers a retry from a broadcast that merely finished', async () => {
    // Retrying the forty that failed out of two thousand is what the page is
    // for; only a *stopped* broadcast blocks.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sent' });
    const run = await makeRun(broadcast.id, { status: 'done' });
    const cust = await makeCustomer(rest.id);
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id, runId: run.id },
      { status: 'failed' }
    );

    expect(await reasonFor(rest.id, row.id)).toBeNull();
  });
});

describe('duplicate welcome rows', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** Two failed welcome rows against one offer — legal, since the index exempts 'initial'. */
  async function siblings() {
    const s = await failedWelcome();
    const second = await makeMessage(
      {
        restaurantId: s.rest.id,
        customerId: s.cust.id,
        campaignId: s.welcome.id,
        offerId: s.off.id,
        recipient: s.cust.email
      },
      { status: 'failed', error: 'connection reset' }
    );
    const db = await testDb();
    const ordered = await db
      .select()
      .from(message)
      .where(eq(message.offerId, s.off.id))
      .orderBy(asc(message.id));
    return { ...s, second, lowest: ordered[0], highest: ordered[1] };
  }

  it('offers exactly one of them, so retrying each cannot mail the code twice', async () => {
    // Checking for an already-*sent* sibling beforehand does not close this:
    // while two admins are both mid-request neither has sent yet, so both
    // reads say clear and both claim their own row. The winner is decided
    // inside the claim instead, by lowest id — arbitrary but stable.
    const { rest, lowest, highest } = await siblings();

    expect(await reasonFor(rest.id, lowest.id)).toBeNull();
    expect(await reasonFor(rest.id, highest.id)).toBe('superseded');
  });

  it('refuses the superseded one without spending an attempt', async () => {
    const { rest, highest } = await siblings();

    expect(await retryMessage(rest.id, highest.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'superseded'
    });
    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
    expect((await rowById(highest.id)).attempts).toBe(1);
  });

  it('calls the loser already-delivered once the winner has sent', async () => {
    const { rest, lowest, highest } = await siblings();
    expect(await retryMessage(rest.id, lowest.id, ORIGIN)).toEqual({ ok: true });

    expect(await reasonFor(rest.id, highest.id)).toBe('already-delivered');
    expect(await retryMessage(rest.id, highest.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'already-delivered'
    });
  });
});

describe('retryMessage', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('re-sends on the same row and replaces every trace of the last attempt', async () => {
    // A retried row that kept the previous attempt's delivery timestamps would
    // silently discard this attempt's webhook events forever — the webhook
    // guards both with `is null` so a duplicate cannot move them.
    const { rest, row } = await failedWelcome({
      providerId: 're_old',
      sentAt: daysFromNow(-2),
      deliveredAt: daysFromNow(-2),
      clickedAt: daysFromNow(-2),
      error: 'hard bounce'
    });
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: true, id: 're_new' });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });

    const after = await rowById(row.id);
    expect(after).toMatchObject({
      status: 'sent',
      attempts: 2,
      // Overwritten, not kept: this is the webhook's only lookup key, and a
      // late bounce for the old id must find nothing rather than flip this row
      // back to failed.
      providerId: 're_new',
      error: null,
      deliveredAt: null,
      clickedAt: null
    });
  });

  it('re-sends with the restaurant’s own postal address in the footer', async () => {
    // Every other sender hands the template a whole restaurant row; this one
    // selects an explicit column list. BuildRow.address being required rather
    // than optional means the type checker already refuses a select that
    // drops the column — this test is the belt on top of that braces,
    // proving the value actually reaches the rendered mail.
    const address = '12 Harbour Row, Portland, ME 04101';
    const { rest, row } = await failedWelcome({}, { address });
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: true, id: 're_new' });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });

    const [, sent] = sendEmail.mock.calls[0];
    expect(sent.html).toContain(address);
    expect(sent.text).toContain(address);
  });

  it('is claimed once, so two clicks produce one send', async () => {
    // Both requests read the row before either claims it, which is exactly the
    // window the compare-and-set on `attempts` exists to close. PGlite
    // serialises the statements, so this resolves the same way every run:
    // whoever claims first moves attempts past the value the other is holding.
    const { rest, row } = await failedWelcome();

    const results = await Promise.all([
      retryMessage(rest.id, row.id, ORIGIN),
      retryMessage(rest.id, row.id, ORIGIN)
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === 'already-retrying')).toHaveLength(1);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    // Two clicks, one attempt spent — not three.
    expect((await rowById(row.id)).attempts).toBe(2);
  });

  it('spends no daily budget on a retry it was always going to refuse', async () => {
    // Fifty clicks on a permanently-dead row would otherwise exhaust the
    // restaurant's allowance and lock out the failures that are fixable.
    const rest = await makeRestaurant({ pausedAt: new Date() });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed' }
    );

    for (let i = 0; i < 5; i++) await retryMessage(rest.id, row.id, ORIGIN);

    const db = await testDb();
    expect(await db.select().from(rateLimit).where(like(rateLimit.key, 'retry:%'))).toHaveLength(0);
  });

  it('consumes exactly one allowance for a genuine attempt', async () => {
    const { rest, row } = await failedWelcome();
    await retryMessage(rest.id, row.id, ORIGIN);

    const db = await testDb();
    const [limit] = await db.select().from(rateLimit).where(like(rateLimit.key, 'retry:email:%'));
    expect(limit.count).toBe(1);
  });

  it('rewrites the error when the provider declines on its own limits', async () => {
    // Left alone it would keep describing the original failure, so an admin
    // reading "hard bounce" would conclude the address is dead when the
    // attempt never reached the provider at all.
    const { rest, row } = await failedWelcome({ error: 'hard bounce' });
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'rate-limited'
    });

    const after = await rowById(row.id);
    expect(after.status).toBe('failed');
    expect(after.error).toBe('Provider rate limit reached; not sent.');
  });

  it('records a fresh failure without pretending it sent', async () => {
    const { rest, row } = await failedWelcome();
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValue({ ok: false, error: 'x'.repeat(400) });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'send-failed'
    });

    const after = await rowById(row.id);
    expect(after.status).toBe('failed');
    expect(after.sentAt).toBeNull();
    expect(after.error).toHaveLength(200);
  });

  it('refuses a message id belonging to another restaurant', async () => {
    const { row } = await failedWelcome();
    const other = await makeRestaurant();
    expect(await retryMessage(other.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'not-failed'
    });
    const { sendEmail } = await emailSpy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('refuses a row that is no longer failed', async () => {
    const { rest, row } = await failedWelcome({ status: 'sent' });
    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'not-failed'
    });
  });

  it('sends a reminder through the reminder template', async () => {
    const { rest, off, row } = await failedWelcome({ kind: 'reminder' });
    await retryMessage(rest.id, row.id, ORIGIN);

    const { sendEmail } = await emailSpy();
    const [, payload] = sendEmail.mock.calls[0];
    expect(payload.html).toContain(`${ORIGIN}/go/${off.token}`);
    expect(payload.html.toLowerCase()).not.toContain('welcome gift');
  });

  it('sends a broadcast retry with the campaign’s own frozen copy', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sent',
      subject: 'Half-price Tuesday',
      body: 'Come in before eight.'
    });
    const run = await makeRun(broadcast.id, { status: 'done' });
    const cust = await makeCustomer(rest.id);
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: broadcast.id, runId: run.id },
      { status: 'failed' }
    );

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });
    const { sendEmail } = await emailSpy();
    const [, payload] = sendEmail.mock.calls[0];
    expect(payload.subject).toBe('Half-price Tuesday');
    expect(payload.html).toContain('Come in before eight.');
  });

  it('rebuilds a birthday retry as a birthday, not an empty broadcast', async () => {
    // A birthday message carries a run and `kind: 'initial'`, exactly like a
    // broadcast's — so dispatching on `runId` sent it through `broadcastEmail`,
    // whose subject and body come off the campaign. An automation's copy lives
    // in code, so both columns are null and the guest received an email with no
    // subject line and no body at all.
    const db = await testDb();
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id, {
      description: 'A free dessert on your birthday'
    });
    const [birthday] = await db
      .insert(campaign)
      .values({
        restaurantId: rest.id,
        type: 'birthday',
        name: 'Birthday offer',
        templateId: template.id,
        status: 'active'
      })
      .returning();
    const run = await makeRun(birthday.id, { status: 'done', runKey: '2026-07-30' });
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: birthday.id,
      runId: run.id
    });
    const row = await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: birthday.id,
        runId: run.id,
        offerId: off.id
      },
      { status: 'failed' }
    );

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });

    const { sendEmail } = await emailSpy();
    const [, payload] = sendEmail.mock.calls[0];
    expect(payload.subject).toContain('Happy birthday');
    expect(payload.subject).not.toBe('');
    expect(payload.html).toContain('Happy birthday');
    expect(payload.html).toContain(`${ORIGIN}/go/${off.token}`);
  });

  it('texts through Twilio and records the message sid', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed', channel: 'sms', recipient: cust.phone }
    );
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: true, sid: 'SM123', status: 'queued' });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });
    expect((await rowById(row.id)).providerId).toBe('SM123');
    // Normalised to E.164 on the way out, and recorded as sent.
    expect(sendSms.mock.calls[0][0]).toMatch(/^\+1\d{10}$/);
  });

  it('refuses a text retry once the day’s SMS spend is gone', async () => {
    // The retry click-cap bounds clicks; the spend ceiling bounds the bill,
    // and a billed path outside it would be a hole in the global blast
    // radius. It also closes a loop: a welcome text refused on a spent budget
    // is ledgered `failed` for this worklist, and retrying it must answer to
    // the same budget that refused it — the worklist delivers that guest
    // tomorrow, it does not bypass today.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed', channel: 'sms', recipient: cust.phone }
    );
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
    );

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'rate-limited'
    });
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    // The row is untouched — still failed, still retryable tomorrow.
    expect((await rowById(row.id)).status).toBe('failed');
  });

  it('refunds the spend tokens when Twilio throttles the retry', async () => {
    // A 20429 means nothing left the building and nothing was billed. Before
    // the SMS result carried `rateLimited`, this wrote the throttle onto the
    // row as its failure; now it takes the same no-op path as a throttled
    // email, and gives the spend tokens back.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
      { status: 'failed', channel: 'sms', recipient: cust.phone }
    );
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({
      ok: false,
      reason: 'rate-limited'
    });
    const after = await rowById(row.id);
    expect(after.status).toBe('failed');
    expect(after.error).toContain('rate limit');
    const db = await testDb();
    const spend = await db.execute<{ key: string; count: number }>(
      sql`select key, count from rate_limit where key in (${'sms:rest:' + rest.id}, 'sms:global')`
    );
    for (const r of spend.rows) expect(Number(r.count)).toBe(0);
  });

  it('re-renders a failed broadcast text as that broadcast, not as a welcome offer', async () => {
    // The SMS builder was one shape while the welcome offer was the only thing
    // that texted. Dispatching on the campaign matters more here than it does
    // for email: the welcome template would send this guest a different message
    // carrying a code from an offer they were never sent.
    const rest = await makeRestaurant();
    const blast = await makeBroadcast(rest.id, {
      status: 'sent',
      channels: 'both',
      smsBody: 'Half price wings tonight.'
    });
    const run = await makeRun(blast.id, { status: 'done', finishedAt: new Date() });
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const row = await makeMessage(
      { restaurantId: rest.id, customerId: cust.id, campaignId: blast.id, runId: run.id },
      { status: 'failed', channel: 'sms', recipient: cust.phone }
    );
    const { sendSms } = await smsSpy();

    expect(await retryMessage(rest.id, row.id, ORIGIN)).toEqual({ ok: true });
    const [, sms] = sendSms.mock.calls[0];
    expect(sms.body).toContain('Half price wings tonight.');
    expect(sms.body).toContain(rest.name);
    // An announcement carries no code — and certainly not one from elsewhere.
    expect(sms.body).not.toContain('Code:');
  });
});
