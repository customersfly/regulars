import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { resetProviders, sentTo, smsSpy } from '../../../tests/support/providers';
import { makeCustomer, makeRestaurant, makeWelcome } from '../../../tests/support/seed';
import { campaign, customer, message } from '$lib/server/db/schema';
import { actions } from './+page.server';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../../tests/support/providers')).smsMock()
);

/**
 * When a signup texts, now that texting is not the demo's alone.
 *
 * Twilio toll-free verification came through, so `restaurant.isDemo` stopped
 * being the gate and `campaign.channels` became it. That swap moved a public,
 * unauthenticated POST from "can never cost money" to "can", which is why every
 * remaining guard between the form and the bill is pinned here: the campaign's
 * own channels, the new-customer rule, consent, pausing, configuration, and the
 * spend caps. The old gate had no test at all — this file is the one that would
 * have caught it being removed by accident rather than on purpose.
 */

const PHONE = '+12125551234';

/** A real (non-demo) restaurant whose welcome campaign texts. */
async function textingRestaurant(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  const { campaign: welcome } = await makeWelcome(rest.id, { channels: 'both' });
  return { rest, welcome };
}

function signUp(slug: string, over: Record<string, string> = {}) {
  const form = new FormData();
  form.set('firstName', 'Nadia');
  form.set('email', 'guest@example.test');
  form.set('phone', PHONE);
  form.set('consent', 'on');
  for (const [key, value] of Object.entries(over)) form.set(key, value);

  return actions.default({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip`),
    request: { formData: async () => form },
    getClientAddress: () => '203.0.113.7',
    cookies: { set: () => {}, get: () => undefined }
  } as unknown as Parameters<(typeof actions)['default']>[0]);
}

/** Every ledger row for a restaurant, so a test can assert on both channels. */
async function ledger(restaurantId: string) {
  const db = await testDb();
  return db.select().from(message).where(eq(message.restaurantId, restaurantId));
}

describe('a signup at a restaurant whose welcome campaign texts', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('texts the guest, though the restaurant is not the demo', async () => {
    // The change itself. Every guard below exists because this line does.
    const { rest } = await textingRestaurant();
    const result = await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).toHaveBeenCalledTimes(1);
    // E.164, not the string the guest typed: this is the value Twilio's console
    // shows and the ledger has to match it to be searchable.
    expect(sendSms.mock.calls[0][0]).toBe(PHONE);
    expect(result).toMatchObject({ smsSent: true, emailSent: true });
  });

  it('sends the same offer on both channels and records a row for each', async () => {
    const { rest } = await textingRestaurant();
    await signUp(rest.slug);

    const rows = await ledger(rest.id);
    expect(rows.map((r) => `${r.channel}:${r.status}`).sort()).toEqual([
      'email:sent',
      'sms:sent'
    ]);
    // One offer, cited by both — a guest holding two codes for one signup would
    // be able to redeem twice.
    expect(new Set(rows.map((r) => r.offerId)).size).toBe(1);

    const { sendSms } = await smsSpy();
    const [, sms] = sendSms.mock.calls[0];
    const [row] = rows.filter((r) => r.channel === 'sms');
    expect(sms.body).toContain(rest.name);
    expect(row.recipient).toBe(PHONE);
    expect(row.providerId).toMatch(/^SM/);
  });

  it('does not text when the campaign is on email alone', async () => {
    // The gate, in its new form. Migration 0019 put every welcome campaign on
    // 'both', so this is the state an owner has to choose — but choosing it has
    // to actually stop the texts.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'email' });

    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await ledger(rest.id)).map((r) => r.channel)).toEqual(['email']);
    // ...and the email is untouched by the decision.
    expect(await sentTo()).toEqual(['guest@example.test']);
  });

  it('never texts the number on file for an address that already exists', async () => {
    // A security control, not a preference, and the one this ungating made
    // load-bearing everywhere rather than in the demo alone: the form proves
    // nothing about who submitted it, so a re-send goes to the inbox and
    // nowhere else. Texting would hand the offer code to whoever posted it.
    const { rest } = await textingRestaurant();
    await makeCustomer(rest.id, {
      email: 'guest@example.test',
      phone: PHONE,
      smsConsentAt: new Date()
    });

    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual(['guest@example.test']);
  });

  it('sends nothing at all for a paused restaurant', async () => {
    const { rest } = await textingRestaurant({ pausedAt: new Date() });
    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual([]);
  });

  it('skips the text, but not the email, when Twilio is not configured', async () => {
    // Preview deployments have no Twilio secrets. The email is the reliable
    // half of the signup and must not depend on the other half's configuration.
    const { rest } = await textingRestaurant();
    const { isSmsConfigured, sendSms } = await smsSpy();
    isSmsConfigured.mockReturnValue(false);

    const result = await signUp(rest.slug);

    expect(sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual(['guest@example.test']);
    expect(result).toMatchObject({ emailSent: true, smsSent: false });
  });

  it('lets the email through when the SMS budget is spent, and ledgers the lost text', async () => {
    // The reason the spend caps are charged after the email is decided: an
    // exhausted SMS budget is a cost ceiling, not an outage. But the text a
    // budget refusal costs a guest is the one send with no second chance —
    // `isNewCustomer` forbids another attempt — so the refusal is recorded as
    // a `failed` row, which is what puts it on the admin retry worklist for
    // when the window resets. Silence here was a guest losing their welcome
    // text permanently with no record it ever nearly happened.
    const { rest } = await textingRestaurant();
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('sms:global', now(), 100000)`
    );

    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual(['guest@example.test']);
    const [row] = (await ledger(rest.id)).filter((r) => r.channel === 'sms');
    expect(row.status).toBe('failed');
    expect(row.error).toContain('budget');
    expect(row.recipient).toBe(PHONE);
  });

  it('records nothing for a refusal on the abuse caps', async () => {
    // The opposite record from a budget refusal, on purpose: the per-phone and
    // per-IP caps refuse requests that should never have happened, and a bot
    // hammering the form must not be able to fill the ledger with rows.
    const { rest } = await textingRestaurant();
    const db = await testDb();
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values (${'sms:phone:' + PHONE}, now(), 100000)`
    );

    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual(['guest@example.test']);
    expect((await ledger(rest.id)).map((r) => r.channel)).toEqual(['email']);
  });

  it('does not email when the welcome campaign is text-only', async () => {
    // 'sms' is a legal value of the channels column even though no current UI
    // writes it onto a welcome campaign. The email leg consults the column
    // exactly as the SMS leg does — "text-only" silently meaning "text and
    // email" is how two modules end up disagreeing about what a value means.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, { channels: 'sms' });

    await signUp(rest.slug);

    const { sendSms } = await smsSpy();
    expect(sendSms).toHaveBeenCalledTimes(1);
    expect(await sentTo()).toEqual([]);
    expect((await ledger(rest.id)).map((r) => r.channel)).toEqual(['sms']);
  });

  it('caches an opt-out and records no row when Twilio answers 21610', async () => {
    // 21610 is Twilio saying the guest replied STOP. That is an opt-out we did
    // not know about, not a delivery failure — putting it in a retryable ledger
    // would make re-sending it one click away, which is a compliance bug.
    const { rest } = await textingRestaurant();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'unsubscribed recipient', code: 21610 });

    const result = await signUp(rest.slug);

    expect((await ledger(rest.id)).map((r) => r.channel)).toEqual(['email']);
    const db = await testDb();
    const [guest] = await db
      .select()
      .from(customer)
      .where(eq(customer.email, 'guest@example.test'));
    expect(guest.smsOptedOutAt).toBeInstanceOf(Date);
    expect(result).toMatchObject({ emailSent: true, smsSent: false });
  });

  it('refunds the spend tokens when Twilio throttles, and keeps the abuse charges', async () => {
    // A 20429 means nothing left the building and nothing was billed, so the
    // spend ceilings get their tokens back — repeated throttles must not be
    // able to drain the day's capacity having sent nothing. The per-phone and
    // per-IP caps stay charged: they meter requests, and this was one. The
    // failed row is still written, because the welcome text has no "still
    // owed" state — the admin worklist is its only retry.
    const { rest } = await textingRestaurant();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    await signUp(rest.slug);

    const [row] = (await ledger(rest.id)).filter((r) => r.channel === 'sms');
    expect(row.status).toBe('failed');
    expect(row.error).toContain('20429');

    const db = await testDb();
    const counts = await db.execute<{ key: string; count: number }>(
      sql`select key, count from rate_limit where key like 'sms:%' order by key`
    );
    const byKey = new Map(counts.rows.map((r) => [r.key, Number(r.count)]));
    expect(byKey.get(`sms:rest:${rest.id}`)).toBe(0);
    expect(byKey.get('sms:global')).toBe(0);
    expect(byKey.get(`sms:phone:${PHONE}`)).toBe(1);
    expect(byKey.get('sms:ip:203.0.113.7')).toBe(1);
  });

  it('records a real failure as failed, so an admin can retry it', async () => {
    const { rest } = await textingRestaurant();
    const { sendSms } = await smsSpy();
    sendSms.mockResolvedValue({ ok: false, error: 'is not a valid phone number', code: 21211 });

    await signUp(rest.slug);

    const [row] = (await ledger(rest.id)).filter((r) => r.channel === 'sms');
    expect(row.status).toBe('failed');
    expect(row.error).toContain('21211');
    // The opt-out cache is for 21610 alone — a bad number is not a STOP.
    const db = await testDb();
    const [guest] = await db
      .select()
      .from(customer)
      .where(eq(customer.email, 'guest@example.test'));
    expect(guest.smsOptedOutAt).toBeNull();
  });

  it('reads the campaign it is sending, not some other restaurant’s', async () => {
    // `channels` is per campaign, so the lookup has to be scoped. A query that
    // found any welcome campaign would make one restaurant's choice everyone's.
    const quiet = await makeRestaurant();
    await makeWelcome(quiet.id, { channels: 'email' });
    const { rest } = await textingRestaurant();

    await signUp(rest.slug);
    const { sendSms } = await smsSpy();
    expect(sendSms).toHaveBeenCalledTimes(1);

    const db = await testDb();
    const [other] = await db.select().from(campaign).where(eq(campaign.restaurantId, quiet.id));
    expect(other.channels).toBe('email');
  });
});
