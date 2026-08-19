import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { customer, message, offer } from '$lib/server/db/schema';
import { runSequence } from '$lib/server/sequence';
import { resetDb, testDb } from '../../../tests/support/db';
import { resetProviders, sentTo, smsSpy } from '../../../tests/support/providers';
import {
  makeBroadcast,
  makeCustomer,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../../tests/support/seed';
import { actions, load } from './+page.server';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../../tests/support/providers')).smsMock()
);

/**
 * The guest marking their own offer redeemed, in front of staff.
 *
 * There is no authorization decision to exercise here — the unguessable token
 * *is* the credential, and the staff-witness requirement is social, not
 * technical (decisions.md). What the spec pins instead is that this second
 * trigger has exactly the semantics of the staff one: the conditional UPDATE
 * settles races and repeats, the inline review request goes out once and
 * interlocks with the hourly backstop through the ledger claim, and the stage
 * policy (welcome-only, paused silence) is decided in the shared core rather
 * than re-derived per surface.
 */

function eventFor(token: string) {
  return {
    params: { token },
    url: new URL(`https://test.local/offer/${token}`),
    locals: { user: undefined },
    cookies: { get: () => undefined },
    getClientAddress: () => '203.0.113.9',
    // The token must come from the URL, never the body — an empty form the
    // action is welcome to ignore proves it reads nothing out of it.
    request: { formData: async () => new FormData() }
  };
}

const runLoad = (token: string) =>
  load(eventFor(token) as unknown as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;

const runSelfRedeem = (token: string) =>
  actions.selfRedeem(
    eventFor(token) as unknown as Parameters<(typeof actions)['selfRedeem']>[0]
  );

/** A real restaurant with one unredeemed welcome offer on the books. */
async function offerAt(
  over: Parameters<typeof makeRestaurant>[0] = {},
  welcomeOver: Parameters<typeof makeWelcome>[1] = {},
  offerOver: Parameters<typeof makeOffer>[1] = {}
) {
  const rest = await makeRestaurant(over);
  const { campaign } = await makeWelcome(rest.id, welcomeOver);
  const cust = await makeCustomer(rest.id);
  const off = await makeOffer(
    { restaurantId: rest.id, customerId: cust.id, campaignId: campaign.id },
    offerOver
  );
  return { rest, cust, off };
}

const reviewRows = async (offerId: string) => {
  const db = await testDb();
  const rows = await db.select().from(message).where(eq(message.offerId, offerId));
  return rows.filter((r) => r.kind === 'review-request');
};

async function redeemedAtOf(offerId: string) {
  const db = await testDb();
  const [row] = await db
    .select({ redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  return row.redeemedAt;
}

/** SvelteKit signals refusal by throwing, so the refusals are caught, not returned. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

describe('the guest marking their own offer redeemed', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('redeems the offer and mails the review request in the same breath', async () => {
    const { cust, off } = await offerAt();

    const result = await runSelfRedeem(off.token);

    expect(result).toMatchObject({ selfRedeemed: true });
    // An age, not an instant, measured from the redemption itself so the
    // client's live window is not extended by the awaited send's latency.
    const age = (result as { redeemedAgoMs: number }).redeemedAgoMs;
    expect(age).toBeGreaterThanOrEqual(0);
    expect(age).toBeLessThan(60_000);
    expect(await redeemedAtOf(off.id)).not.toBeNull();
    expect(await sentTo()).toEqual([cust.email]);
    expect(await reviewRows(off.id)).toMatchObject([
      { kind: 'review-request', channel: 'email', status: 'sent', recipient: cust.email }
    ]);
  });

  it('and the hourly backstop then sends nothing', async () => {
    // The claim is what dedupes, not the window. PGlite is single-connection,
    // so the interleaving is written out rather than raced: redeem, then tick.
    const { off } = await offerAt();
    await runSelfRedeem(off.token);

    const { reviewRequests } = await runSequence('https://test.local');

    expect(reviewRequests).toMatchObject({ due: 0, sent: 0 });
    expect(await sentTo()).toHaveLength(1);
    expect(await reviewRows(off.id)).toHaveLength(1);
  });

  it('refuses an already-redeemed offer and mails nobody twice', async () => {
    const { off } = await offerAt({}, {}, { redeemedAt: new Date() });

    const result = await runSelfRedeem(off.token);

    expect(result).toMatchObject({ status: 409, data: { failedStatus: 'redeemed' } });
    expect(await sentTo()).toEqual([]);
  });

  it('refuses an expired offer and leaves it unredeemed', async () => {
    const { off } = await offerAt({}, {}, { expiresAt: new Date(Date.now() - 86_400_000) });

    const result = await runSelfRedeem(off.token);

    expect(result).toMatchObject({ status: 409, data: { failedStatus: 'expired' } });
    expect(await redeemedAtOf(off.id)).toBeNull();
    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing for the loser of a redeem race', async () => {
    // Guest taps twice, or guest and staff land together: the conditional
    // UPDATE picks one winner and the loser reports the true state.
    const { off } = await offerAt();

    await runSelfRedeem(off.token);
    const second = await runSelfRedeem(off.token);

    expect(second).toMatchObject({ status: 409, data: { failedStatus: 'redeemed' } });
    expect(await sentTo()).toHaveLength(1);
    expect(await reviewRows(off.id)).toHaveLength(1);
  });

  it('404s an unknown token from both the load and the action', async () => {
    expect((await thrownBy(() => runLoad('no-such-token')))?.status).toBe(404);
    expect((await thrownBy(() => runSelfRedeem('no-such-token')))?.status).toBe(404);
  });

  it('redeems on the demo restaurant but says nothing at all', async () => {
    // The demo walkthrough gets the full flow, and the send suppression lives
    // in `sendReviewRequestNow`, not at this call site — same answer as staff.
    const { off } = await offerAt({ isDemo: true });

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing for a birthday-issued redemption', async () => {
    // Welcome-only (STAGE_CAMPAIGN_TYPES), decided in the shared core.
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

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });

    expect(await sentTo()).toEqual([]);
    const { sendSms } = await smsSpy();
    expect(sendSms).not.toHaveBeenCalled();
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing for a broadcast-issued redemption either', async () => {
    const rest = await makeRestaurant();
    const blast = await makeBroadcast(rest.id, { status: 'sent' });
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: blast.id
    });

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });

    expect(await sentTo()).toEqual([]);
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('sends nothing while the restaurant is paused, and leaves it owed', async () => {
    const { off } = await offerAt({ pausedAt: new Date() });

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });

    expect(await sentTo()).toEqual([]);
    // The absence is the point: unpause within two days and the backstop sends.
    expect(await reviewRows(off.id)).toEqual([]);
  });

  it('bounds bogus tokens per IP without starving valid ones behind the same NAT', async () => {
    // The design expects every guest on the venue's Wi-Fi to share one IP, so
    // the miss-path budget must be one bogus traffic alone can exhaust: after
    // the flood 429s, a legitimate guest's valid token still redeems.
    const { cust, off } = await offerAt();

    for (let i = 0; i < 60; i++) {
      expect((await thrownBy(() => runSelfRedeem(`bogus-${i}`)))?.status).toBe(404);
    }
    expect(await runSelfRedeem('bogus-final')).toMatchObject({ status: 429 });

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });
    expect(await redeemedAtOf(off.id)).not.toBeNull();
    expect(await sentTo()).toEqual([cust.email]);
  });

  it('bounds attempts per offer on the valid path', async () => {
    // A guest retrying a flaky tap fits well inside the budget; hammering one
    // token for conditional-UPDATE writes does not. The first attempt redeems,
    // the replays 409 honestly, and the budget's edge turns to 429.
    const { off } = await offerAt();

    expect(await runSelfRedeem(off.token)).toMatchObject({ selfRedeemed: true });
    for (let i = 0; i < 9; i++) {
      expect(await runSelfRedeem(off.token)).toMatchObject({
        status: 409,
        data: { failedStatus: 'redeemed' }
      });
    }
    expect(await runSelfRedeem(off.token)).toMatchObject({ status: 429 });
    expect(await sentTo()).toHaveLength(1);
  });

  it('still reports each status from the load with the campaign join in place', async () => {
    const active = await offerAt();
    expect(await runLoad(active.off.token)).toMatchObject({ status: 'active', redeemedAgoMs: null });

    const redeemed = await offerAt({}, {}, { redeemedAt: new Date() });
    const page = await runLoad(redeemed.off.token);
    expect(page).toMatchObject({ status: 'redeemed' });
    // An age, not an instant: the client anchors it to its own clock, so a
    // skewed phone clock cannot distort the live confirmation screen.
    expect(page.redeemedAgoMs).toBeGreaterThanOrEqual(0);
    expect(page.redeemedAgoMs).toBeLessThan(60_000);

    const expired = await offerAt({}, {}, { expiresAt: new Date(Date.now() - 86_400_000) });
    expect(await runLoad(expired.off.token)).toMatchObject({ status: 'expired' });
  });

  it('serves the greeting word only — the full name never enters the page payload', async () => {
    // Everything the load returns is serialized into the response, and the
    // offer URL is a bearer credential that link scanners prefetch. The page
    // greets by first word, so that word is all it is given.
    const { rest, off } = await offerAt();
    const db = await testDb();
    await db
      .update(customer)
      .set({ name: 'Elena Rossi' })
      .where(eq(customer.restaurantId, rest.id));

    const page = await runLoad(off.token);

    expect(page.greeting).toBe('Elena');
    expect(page).not.toHaveProperty('name');
    expect(JSON.stringify(page)).not.toContain('Rossi');
  });

  it('hands the page the restaurant mark, logo or none, so it can draw the same fallback', async () => {
    // Null is the monogram branch, a key is the logo branch — the page renders
    // whichever the signup page and the emails would for this restaurant.
    const plain = await offerAt();
    expect(await runLoad(plain.off.token)).toMatchObject({ logoKey: null });

    const branded = await offerAt({ logoKey: 'logos/abc123.png' });
    expect(await runLoad(branded.off.token)).toMatchObject({ logoKey: 'logos/abc123.png' });
  });
});
