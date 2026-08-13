import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { message } from '$lib/server/db/schema';
import { runSequence } from '$lib/server/sequence';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo, smsSpy } from '../../tests/support/providers';
import {
  makeBroadcast,
  makeCustomer,
  makeMember,
  makeOffer,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../tests/support/seed';
import { actions, load } from './+page.server';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../tests/support/providers')).smsMock()
);

/**
 * Who may redeem, which is the one authorization decision on this route and the
 * only one a membership lookup now answers.
 *
 * Driven through `load` and the `redeem` action directly, like the unsubscribe
 * spec: the decision lives in a private helper both call, so exercising them is
 * the only way to reach it. The action matters as much as the load — it is the
 * write, and a form action runs no parent load to lean on.
 */

// `role` is nullable on the user row — admins are inserted by hand, so an
// account with no role at all is a state this route has to survive.
type Actor = { id: string; role: string | null } | undefined;

function eventFor(code: string, user: Actor, form?: FormData) {
  return {
    url: new URL(`https://test.local/redeem?code=${encodeURIComponent(code)}`),
    locals: { user },
    cookies: { get: () => undefined },
    getClientAddress: () => '203.0.113.7',
    request: { formData: async () => form ?? new FormData() }
  };
}

// The generated PageServerLoad admits `void`, which this load never returns;
// narrowed so the assertions can read `.lookup` without a per-call cast.
const runLoad = (code: string, user: Actor) =>
  load(eventFor(code, user) as unknown as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;

function runRedeem(code: string, user: Actor) {
  const form = new FormData();
  form.set('code', code);
  return actions.redeem(
    eventFor(code, user, form) as unknown as Parameters<(typeof actions)['redeem']>[0]
  );
}

function runRecordCheck(code: string, user: Actor, amount: string) {
  const form = new FormData();
  form.set('code', code);
  form.set('amount', amount);
  return actions.recordCheck(
    eventFor(code, user, form) as unknown as Parameters<(typeof actions)['recordCheck']>[0]
  );
}

/** A real restaurant with one unredeemed offer on the books. */
async function offerAt(
  over: Parameters<typeof makeRestaurant>[0] = {},
  welcomeOver: Parameters<typeof makeWelcome>[1] = {},
  custOver: Parameters<typeof makeCustomer>[1] = {}
) {
  const rest = await makeRestaurant(over);
  const { campaign } = await makeWelcome(rest.id, welcomeOver);
  const cust = await makeCustomer(rest.id, custOver);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: campaign.id
  });
  return { rest, cust, off };
}

/** Every ledger row this offer carries, whatever its stage or state. */
async function rowsFor(offerId: string) {
  const db = await testDb();
  return db.select().from(message).where(eq(message.offerId, offerId));
}

const reviewRows = async (offerId: string) =>
  (await rowsFor(offerId)).filter((r) => r.kind === 'review-request');

/** SvelteKit signals refusal by throwing, so the refusals are caught, not returned. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('who may redeem an offer', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('lets staff redeem at the restaurant they belong to', async () => {
    const { rest, off } = await offerAt();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const page = await runLoad(off.code, staff);

    expect(page.lookup).toMatchObject({ status: 'valid' });
    expect(await runRedeem(off.code, staff)).toMatchObject({ redeemed: true });
  });

  it('refuses staff at a restaurant they do not belong to', async () => {
    // The membership lookup replacing a scalar comparison. A staff login is
    // one restaurant's shared counter credential, so reaching another's offer
    // is the thing this check exists to stop.
    const mine = await makeRestaurant();
    const theirs = await offerAt();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, mine.id);

    expect((await thrownBy(() => runLoad(theirs.off.code, staff)))?.status).toBe(403);
    // And on the write, not only the read — a POST runs no parent load.
    expect((await thrownBy(() => runRedeem(theirs.off.code, staff)))?.status).toBe(403);
  });

  it('refuses a staff account holding no membership at all', async () => {
    // The state a half-made credential leaves behind. It fails closed.
    const { off } = await offerAt();
    const staff = await makeUser({ role: 'staff' });

    expect((await thrownBy(() => runLoad(off.code, staff)))?.status).toBe(403);
  });

  it('refuses an owner, even at their own restaurant', async () => {
    // Deliberate: the owner's view is read-only, and redemption is the one
    // write that moves the revenue their dashboard reports.
    const { rest, off } = await offerAt();
    const owner = await makeUser({ role: 'owner' });
    await makeMember(owner.id, rest.id);

    expect((await thrownBy(() => runLoad(off.code, owner)))?.status).toBe(403);
  });

  it('lets a CustomersFly admin redeem anywhere, with no membership', async () => {
    const { off } = await offerAt();
    const admin = await makeUser({ role: 'admin' });

    expect((await runLoad(off.code, admin)).lookup).toMatchObject({ status: 'valid' });
  });

  it('sends a signed-out device to log in and come back to the code', async () => {
    const { off } = await offerAt();

    const thrown = await thrownBy(() => runLoad(off.code, undefined));

    expect(thrown?.status).toBe(302);
    // The scanned code survives the round trip, so the phone lands back on it.
    expect(thrown?.location).toContain(encodeURIComponent(off.code));
  });

  it('leaves the demo restaurant open to anyone', async () => {
    // Playing the staff role without an account is the point of the
    // walkthrough (functional spec §8).
    const { off } = await offerAt({ isDemo: true });

    expect((await runLoad(off.code, undefined)).lookup).toMatchObject({ status: 'valid' });
  });

  it('lets anonymous junk exhaust only its own budget, never the staff device behind the same NAT', async () => {
    // The staff phone shares the venue's IP with every guest. A signed-in
    // session draws a per-user budget, so probing bogus codes from the guest
    // Wi-Fi 429s on the anonymous pool while the counter keeps redeeming.
    const { rest, off } = await offerAt();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    for (let i = 0; i < 60; i++) {
      expect(await runRedeem(`BOGUS-${i}`, undefined)).toMatchObject({ status: 404 });
    }
    expect(await runRedeem('BOGUS-FINAL', undefined)).toMatchObject({ status: 429 });

    expect(await runRedeem(off.code, staff)).toMatchObject({ redeemed: true });
  });
});

/**
 * The review request, sent from the redemption that earned it rather than
 * discovered by a window a day later (decisions.md §29).
 *
 * Two properties carry most of the weight here. The send must not be able to
 * break the redemption — that write has already landed and already succeeded by
 * the time anything is mailed — and it must interlock with the hourly backstop
 * through the ledger claim, not through the clock. Everything that would leave
 * a guest legitimately still owed their request asserts on the *absence* of a
 * row, because a row of any status is what blocks the backstop.
 */
describe('the review request sent at redemption', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** An admin redeems: reaches any restaurant, and needs no membership row. */
  const anAdmin = () => makeUser({ role: 'admin' });

  it('mails the guest the moment staff confirm the code', async () => {
    const { cust, off } = await offerAt();

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });

    expect(await sentTo()).toEqual([cust.email]);
    expect(await reviewRows(off.id)).toMatchObject([
      { kind: 'review-request', channel: 'email', status: 'sent', recipient: cust.email }
    ]);
    expect((await reviewRows(off.id))[0].providerId).toMatch(/^re_/);
  });

  it('and the hourly backstop then sends nothing', async () => {
    // The claim is what dedupes, not the window — which is the whole reason the
    // window may now run right up to `now`. PGlite is single-connection, so the
    // interleaving is written out rather than raced: redeem, then tick.
    const { off } = await offerAt();
    await runRedeem(off.code, await anAdmin());

    const { reviewRequests } = await runSequence('https://test.local');

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toHaveLength(1);
    expect(await reviewRows(off.id)).toHaveLength(1);
  });

  it('sends nothing for the loser of a redeem race', async () => {
    const { off } = await offerAt();
    const admin = await anAdmin();

    await runRedeem(off.code, admin);
    const second = await runRedeem(off.code, admin);

    expect(second).toMatchObject({ status: 409 });
    expect(await sentTo()).toHaveLength(1);
  });

  it('says nothing at all on the demo restaurant', async () => {
    // Anyone may redeem there, so an inline send would be an unauthenticated
    // button for mailing strangers. No row either: the demo is excluded from
    // the backstop too, and its data is purged rather than delivered.
    const { off } = await offerAt({ isDemo: true });

    await runRedeem(off.code, undefined);

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing while the restaurant is paused, and leaves it owed', async () => {
    const { off } = await offerAt({ pausedAt: new Date() });

    await runRedeem(off.code, await anAdmin());

    expect(await sentTo()).toEqual([]);
    // The absence is the point: unpause within two days and the backstop sends.
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing with no review link, and leaves it owed', async () => {
    const { off } = await offerAt({ googleReviewUrl: null });

    await runRedeem(off.code, await anAdmin());

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('writes no row when there is no email provider configured', async () => {
    // A preview deployment has no Resend key. Without this guard every preview
    // redemption would settle a `failed` row — and a failed row is a claim, so
    // it would block the backstop from ever sending that guest their request.
    (await emailSpy()).isEmailConfigured.mockReturnValue(false);
    const { off } = await offerAt();

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('texts as well when the review texts are on, through the short redirect', async () => {
    const { cust, off } = await offerAt(
      {},
      { reviewChannels: 'both' },
      { smsConsentAt: new Date() }
    );

    await runRedeem(off.code, await anAdmin());

    const { sendSms } = await smsSpy();
    const body = String(sendSms.mock.calls[0][1].body);
    expect(body).toContain(`https://test.local/review/${off.token}`);
    // Never the restaurant's raw Google URL: it would not fit in a segment.
    expect(body).not.toContain('g.page');
    expect((await reviewRows(off.id)).map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('does not text when the review texts are on email alone', async () => {
    const { off } = await offerAt({}, { reviewChannels: 'email' }, { smsConsentAt: new Date() });

    await runRedeem(off.code, await anAdmin());

    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect((await reviewRows(off.id)).map((r) => r.channel)).toEqual(['email']);
  });

  it('is not moved by the reminder switch, which is a different question', async () => {
    // The split's inline half: reminder texts off, review texts on — the
    // review request still texts. One shared column could not say this.
    const { off } = await offerAt(
      {},
      { reminderChannels: 'email', reviewChannels: 'both' },
      { smsConsentAt: new Date() }
    );

    await runRedeem(off.code, await anAdmin());

    expect((await reviewRows(off.id)).map((r) => r.channel).sort()).toEqual(['email', 'sms']);
  });

  it('sends nothing for a birthday-issued redemption, and writes no row', async () => {
    // The review request is welcome-only (STAGE_CAMPAIGN_TYPES): a birthday
    // redemption is a regular already, not the first-visit loop the ask
    // belongs to. No row on purpose — there is nothing the backstop should
    // later send either, and it applies the same type filter.
    const rest = await makeRestaurant();
    const { campaign: bday } = await makeWelcome(rest.id, {
      type: 'birthday',
      name: 'Birthday offer',
      reviewChannels: 'both'
    });
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: bday.id
    });

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });

    expect(await sentTo()).toEqual([]);
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing for a broadcast-issued redemption either', async () => {
    const rest = await makeRestaurant();
    const blast = await makeBroadcast(rest.id, { status: 'sent' });
    const cust = await makeCustomer(rest.id, { smsConsentAt: new Date() });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: blast.id
    });

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('still texts a guest who opted out of email but consented to texts', async () => {
    // The two channels carry their own consent, so one refusal is not both.
    const { off } = await offerAt(
      {},
      { reviewChannels: 'both' },
      { smsConsentAt: new Date(), emailOptedOutAt: new Date() }
    );

    await runRedeem(off.code, await anAdmin());

    expect(await sentTo()).toEqual([]);
    expect((await reviewRows(off.id)).map((r) => r.channel)).toEqual(['sms']);
  });

  it('does not fail the redemption when the provider refuses', async () => {
    const { off } = await offerAt();
    (await emailSpy()).sendEmail.mockResolvedValue({ ok: false, error: 'bounced' });

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });

    // Recorded as failed, which is what puts it on the admin retry worklist —
    // the recovery path for a send that was attempted, as against the backstop,
    // which is the recovery path for one that never was.
    expect(await reviewRows(off.id)).toMatchObject([{ status: 'failed', error: 'bounced' }]);
  });

  it('does not fail the redemption when the provider throws', async () => {
    const { off } = await offerAt();
    (await emailSpy()).sendEmail.mockRejectedValue(new Error('socket hang up'));

    expect(await runRedeem(off.code, await anAdmin())).toMatchObject({ redeemed: true });
  });

  it('sends nothing from the check-amount step', async () => {
    // Redemption is the trigger; the amount is optional and often skipped, so
    // hanging the request off it would lose the guests who never get one.
    const { off } = await offerAt();
    await runRedeem(off.code, await anAdmin());
    const before = (await sentTo()).length;

    await runRecordCheck(off.code, await anAdmin(), '42.50');

    expect(await sentTo()).toHaveLength(before);
    expect(await reviewRows(off.id)).toHaveLength(1);
  });
});
