import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../tests/support/providers';
import {
  daysFromNow,
  makeBroadcast,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeRun,
  makeTemplate,
  makeWelcome
} from '../../tests/support/seed';
import { runDueBroadcasts, STALE_PENDING_MINUTES } from './broadcast-drain';
import { cancelBroadcast } from './broadcasts';
import { campaign, campaignRun, message, offer, offerTemplate } from './db/schema';

const ORIGIN = 'https://test.local';

/**
 * PGlite runs one statement at a time, so nothing here is a real race. That is
 * a feature: every "two drains at once" scenario below is written as the exact
 * interleaving it would resolve into — claim A, claim B, settle A — which is
 * far more repeatable than firing two requests and hoping to hit the window.
 */

/** A broadcast in flight, with `count` opted-in guests. */
async function sending(count: number, opts: { offerDrop?: boolean } = {}) {
  const rest = await makeRestaurant();
  const template = opts.offerDrop ? await makeTemplate(rest.id) : null;
  const broadcast = await makeBroadcast(rest.id, {
    status: 'sending',
    templateId: template?.id ?? null
  });
  const customers = [];
  for (let i = 0; i < count; i++) customers.push(await makeCustomer(rest.id));
  const run = await makeRun(broadcast.id, { plannedRecipients: count });
  return { rest, broadcast, run, customers, template };
}

describe('runDueBroadcasts', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails everyone once, issues their offers, and finishes the run', async () => {
    const { broadcast, run, customers } = await sending(3, { offerDrop: true });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ due: 3, sent: 3, failed: 0, finished: true });
    expect((await sentTo()).sort()).toEqual(customers.map((c) => c.email).sort());

    const db = await testDb();
    // One ledger row and one offer per guest, both tied to this run.
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === 'sent')).toBe(true);
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(3);

    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(after.status).toBe('done');
    expect(after.finishedAt).toBeInstanceOf(Date);
    const [c] = await db.select().from(campaign).where(eq(campaign.id, broadcast.id));
    expect(c.status).toBe('sent');
    expect(c.sentAt).toBeInstanceOf(Date);
  });

  it('sends an announcement without minting offers', async () => {
    const { run } = await sending(2);

    await runDueBroadcasts(ORIGIN);

    const db = await testDb();
    expect(await db.select().from(offer)).toHaveLength(0);
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows.every((r) => r.offerId === null)).toBe(true);
  });

  it('puts the guest’s own tracked link, and the template’s code, in their email', async () => {
    const { customers, template } = await sending(1, { offerDrop: true });
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ promoCode: 'WINGS50' })
      .where(eq(offerTemplate.id, template!.id));

    await runDueBroadcasts(ORIGIN);

    const [issued] = await db.select().from(offer);
    const { sendEmail } = await emailSpy();
    const [to, payload] = sendEmail.mock.calls[0];
    expect(to).toBe(customers[0].email);
    expect(payload.html).toContain('WINGS50');
    expect(payload.html).toContain(`${ORIGIN}/go/${issued.token}`);
    // Snapshotted onto the offer, so a retry re-renders the same promise.
    expect(issued.promoCode).toBe('WINGS50');
  });

  it('leaves out a guest who signed up after the run started', async () => {
    // The audience is frozen at the run's start, or the run has no defined
    // terminating set and can never be finished.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const early = await makeCustomer(rest.id, { createdAt: daysFromNow(-1) });
    await makeRun(broadcast.id, { plannedRecipients: 1 });
    // Signed up after the run took its snapshot.
    const latecomer = await makeCustomer(rest.id, { createdAt: daysFromNow(1) });

    await runDueBroadcasts(ORIGIN);

    const mailed = await sentTo();
    expect(mailed).toEqual([early.email]);
    expect(mailed).not.toContain(latecomer.email);
  });

  it('skips an opted-out guest', async () => {
    const { rest, customers } = await sending(1);
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() });

    await runDueBroadcasts(ORIGIN);

    expect(await sentTo()).toEqual([customers[0].email]);
  });

  it('does not reach a recipient another drain already claimed', async () => {
    // The anti-join. This is what makes the batch advance rather than
    // returning the same head of the queue every tick.
    const { rest, broadcast, run, customers } = await sending(2);
    await makeMessage({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: broadcast.id,
      runId: run.id,
      recipient: customers[0].email
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].due).toBe(1);
    expect(await sentTo()).toEqual([customers[1].email]);
  });

  it('never mints a second offer for a guest already holding a live one', async () => {
    // Held from the welcome sequence, so `run_id` is null — the case that
    // forces the exemption onto `is distinct from`. A bare `<>` answers NULL
    // here, SQL reads that as "no match", and the guest would be mailed a
    // second live code. An offer from *this* run is a different case entirely:
    // see the rate-limit test below, where it must not exclude them.
    const { rest, customers } = await sending(1, { offerDrop: true });
    const { campaign: welcome } = await makeWelcome(rest.id);
    await makeOffer({
      restaurantId: rest.id,
      customerId: customers[0].id,
      campaignId: welcome.id,
      runId: null
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].due).toBe(0);
    expect(await sentTo()).toEqual([]);
    const db = await testDb();
    expect(await db.select().from(offer)).toHaveLength(1);
  });

  it('settles a guest whose offer died before the send, and still finishes', async () => {
    // A nastier corner: the expired offer no longer excludes them from the
    // audience, but `offer_customer_active_uq` knows nothing about expiry, so
    // minting the replacement violates it — and adopting a dead code is off
    // the table. The outcome must be a `failed` row, not an error: an error
    // writes nothing, so the guest would stay due on every tick and hold the
    // run in `sending` forever.
    const { rest, broadcast, run, customers } = await sending(2, { offerDrop: true });
    const dead = await makeOffer(
      {
        restaurantId: rest.id,
        customerId: customers[0].id,
        campaignId: broadcast.id,
        runId: run.id
      },
      { expiresAt: daysFromNow(-1) }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, failed: 1, errors: 0, finished: true });
    expect(await sentTo()).toEqual([customers[1].email]);

    // The failed row cites the code that died, so the retry worklist can show
    // why the button is grey instead of resending it.
    const db = await testDb();
    const [settled] = await db
      .select()
      .from(message)
      .where(and(eq(message.runId, run.id), eq(message.customerId, customers[0].id)));
    expect(settled.status).toBe('failed');
    expect(settled.error).toBe('offer window closed before send');
    expect(settled.offerId).toBe(dead.id);
  });

  it('gives the claim back when the provider declines on its own limits', async () => {
    // Nothing was sent, so settling `failed` would drop that guest from the
    // run for good — the anti-join tests existence, not status.
    const { run, customers } = await sending(2);
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const first = await runDueBroadcasts(ORIGIN);
    expect(first.runs[0].rateLimited).toBe(true);
    expect(first.runs[0].finished).toBe(false);

    const db = await testDb();
    // One settled row; the refused claim was deleted rather than left behind.
    expect(await db.select().from(message).where(eq(message.runId, run.id))).toHaveLength(1);

    // Next tick, with the limit lifted, reaches the guest who was refused.
    sendEmail.mockResolvedValue({ ok: true, id: 're_2' });
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0].finished).toBe(true);

    // Asserted on the ledger rather than on the calls: the refused recipient
    // was *attempted* twice, which is the point — they were not dropped — but
    // only one send ever landed, so there is exactly one row each.
    const settled = await db.select().from(message).where(eq(message.runId, run.id));
    expect(settled).toHaveLength(2);
    expect(settled.every((r) => r.status === 'sent')).toBe(true);
    expect(settled.map((r) => r.recipient).sort()).toEqual(customers.map((c) => c.email).sort());
  });

  it('adopts the offer it already minted for a guest the limit refused', async () => {
    // The offer drop's version of the test above, and the harder one: the drop
    // mints before it claims, so the refund gives back the claim but leaves a
    // live offer behind. Without the run's own offers exempted from the
    // audience, that orphan excludes its own holder — the run would close a
    // recipient short *on this very tick*, the guest would never hear about the
    // code they hold, and it would block them from offer drops until it
    // expired.
    const { run, customers } = await sending(2, { offerDrop: true });
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const first = await runDueBroadcasts(ORIGIN);
    expect(first.runs[0].rateLimited).toBe(true);
    expect(first.runs[0].finished).toBe(false);

    // Whom the limit refused, from the call rather than from row order.
    const refused = sendEmail.mock.calls[1][0];
    expect(customers.map((c) => c.email)).toContain(refused);

    const db = await testDb();
    expect(await db.select().from(message).where(eq(message.runId, run.id))).toHaveLength(1);
    // Both offers minted; the refused guest's is the orphan.
    const minted = await db.select().from(offer).where(eq(offer.runId, run.id));
    expect(minted).toHaveLength(2);
    const orphan = minted.find(
      (o) => o.customerId === customers.find((c) => c.email === refused)!.id
    );
    expect(orphan).toBeDefined();

    sendEmail.mockResolvedValue({ ok: true, id: 're_2' });
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0].finished).toBe(true);

    const settled = await db.select().from(message).where(eq(message.runId, run.id));
    expect(settled).toHaveLength(2);
    expect(settled.every((r) => r.status === 'sent')).toBe(true);
    expect(settled.map((r) => r.recipient).sort()).toEqual(customers.map((c) => c.email).sort());

    // Adopted, not re-minted: still two offers, and the refused guest's mail
    // carries the very code that was cut for them on the first tick.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
    const [mailed] = settled.filter((r) => r.recipient === refused);
    expect(mailed.offerId).toBe(orphan!.id);
  });

  it('fails a refused guest whose window closes before the retry, instead of wedging', async () => {
    // The worst composition of the two tests above: a 429 leaves an orphan,
    // and the offer window closes before the limit does. The orphan can be
    // neither adopted (dead) nor replaced (`offer_customer_active_uq` ignores
    // expiry), so without a terminal path the guest is due on every tick and
    // the run never leaves `sending`.
    const { run, customers } = await sending(2, { offerDrop: true });
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: 'rate_limit_exceeded' });

    const first = await runDueBroadcasts(ORIGIN);
    expect(first.runs[0]).toMatchObject({ rateLimited: true, finished: false });

    const refused = sendEmail.mock.calls[1][0];
    const refusedId = customers.find((c) => c.email === refused)!.id;

    // The window closes between ticks.
    const db = await testDb();
    await db
      .update(offer)
      .set({ expiresAt: daysFromNow(-1) })
      .where(eq(offer.customerId, refusedId));

    sendEmail.mockResolvedValue({ ok: true, id: 're_2' });
    const second = await runDueBroadcasts(ORIGIN);
    expect(second.runs[0]).toMatchObject({ sent: 0, failed: 1, errors: 0, finished: true });

    // No third code was minted, and the failed row cites the one that died.
    expect(await db.select().from(offer).where(eq(offer.runId, run.id))).toHaveLength(2);
    const [failedRow] = await db
      .select()
      .from(message)
      .where(and(eq(message.runId, run.id), eq(message.customerId, refusedId)));
    expect(failedRow.status).toBe('failed');
    expect(failedRow.error).toBe('offer window closed before send');
  });

  it('fails the recipients a passed offerEndsAt leaves unreached, and finishes', async () => {
    // A fixed window can close mid-run with guests still unreached. They were
    // never minted a code, and minting one now would mail something dead on
    // arrival — the honest outcome is a failed row and a run that completes.
    const { broadcast, run } = await sending(1, { offerDrop: true });
    const db = await testDb();
    await db
      .update(campaign)
      .set({ offerEndsAt: daysFromNow(-1) })
      .where(eq(campaign.id, broadcast.id));

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 0, failed: 1, errors: 0, finished: true });
    expect(await sentTo()).toEqual([]);
    // Nothing was minted; there is no dead code for the row to cite.
    expect(await db.select().from(offer)).toHaveLength(0);
    const [row] = await db.select().from(message).where(eq(message.runId, run.id));
    expect(row.status).toBe('failed');
    expect(row.offerId).toBeNull();
  });

  it('records a send that failed on its merits, and still finishes', async () => {
    // A bad address is a fact about that guest, not a reason to stall the run.
    const { run } = await sending(2);
    const { sendEmail } = await emailSpy();
    sendEmail
      .mockResolvedValueOnce({ ok: true, id: 're_1' })
      .mockResolvedValueOnce({ ok: false, error: 'invalid recipient' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0]).toMatchObject({ sent: 1, failed: 1, finished: true });
    const db = await testDb();
    const rows = await db.select().from(message).where(eq(message.runId, run.id));
    expect(rows.map((r) => r.status).sort()).toEqual(['failed', 'sent']);
  });

  it('will not finish a run while a claim is still in flight', async () => {
    // due = 0 is not enough. Without the pending check, one drain can mark a
    // run done while another drain's claimed rows are still going out — and if
    // that one dies, the run reads `done` with guests never mailed.
    const { rest, broadcast, run, customers } = await sending(2);
    const db = await testDb();
    // Claim both, settle only one: exactly the state a second drain leaves.
    for (const [i, c] of customers.entries()) {
      await makeMessage(
        {
          restaurantId: rest.id,
          customerId: c.id,
          campaignId: broadcast.id,
          runId: run.id,
          recipient: c.email
        },
        { status: i === 0 ? 'sent' : 'pending' }
      );
    }

    const blocked = await runDueBroadcasts(ORIGIN);
    expect(blocked.runs[0]).toMatchObject({ due: 0, finished: false });
    expect((await db.select().from(campaignRun).where(eq(campaignRun.id, run.id)))[0].status).toBe(
      'running'
    );

    // Settle the straggler, and the next tick can close the run.
    await db.update(message).set({ status: 'sent' }).where(eq(message.status, 'pending'));
    const done = await runDueBroadcasts(ORIGIN);
    expect(done.runs[0].finished).toBe(true);
  });

  it('stops mid-batch when the broadcast is cancelled while it sends', async () => {
    // "Stop sending" promises nobody else is emailed. The check runs every
    // STOP_CHECK_EVERY recipients, so the bound is that many more — not the
    // rest of the batch.
    //
    // The drain paces itself with a real `setTimeout` (GAP_MS between sends),
    // and the cancel here lands on send one while the stop-check only fires
    // after STOP_CHECK_EVERY — so ~20 paced sends happen before it notices,
    // which is ~2.4s of genuine sleeping. Collapsing the delay to zero keeps
    // the ordering the assertion depends on while giving that time back; the
    // pacing itself is not what this test is about. Not fake timers: PGlite's
    // own async work resolves on real timers and freezing the clock would
    // deadlock it.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, broadcast, customers } = await sending(40);
      const { sendEmail } = await emailSpy();
      let calls = 0;
      sendEmail.mockImplementation(async () => {
        if (++calls === 1) await cancelBroadcast(rest.id, broadcast.id);
        return { ok: true, id: `re_${calls}` };
      });

      const tick = await runDueBroadcasts(ORIGIN);

      expect(tick.runs[0].stopped).toBe(true);
      expect(tick.runs[0].finished).toBe(false);
      expect(calls).toBeLessThan(customers.length);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not call a paused broadcast sent when recipients are left', async () => {
    // Pausing mid-batch is the one place the shared fan-out differs from the
    // loop it replaced: the old code skipped the completion check whenever it
    // stopped early, the engine always asks. Asking is safe *because*
    // `finishIfDrained` re-reads the ledger rather than trusting the loop — but
    // unlike a cancel, a pause leaves the run `running`, so the CAS could fire.
    // If it ever did with people unreached, the campaign would read `sent` and
    // the run would close, and those guests would never be mailed.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);

    try {
      const { rest, broadcast, run } = await sending(40);
      const db = await testDb();
      const { sendEmail } = await emailSpy();
      let calls = 0;
      sendEmail.mockImplementation(async () => {
        if (++calls === 1) {
          await db.execute(sql`update "restaurant" set paused_at = now() where id = ${rest.id}`);
        }
        return { ok: true, id: `re_${calls}` };
      });

      const tick = await runDueBroadcasts(ORIGIN);

      expect(tick.runs[0].stopped).toBe(true);
      expect(tick.runs[0].finished).toBe(false);

      const [c] = await db.select().from(campaign).where(eq(campaign.id, broadcast.id));
      expect(c.status).toBe('sending');
      const [r] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
      expect(r.status).toBe('running');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses to drain a paused restaurant', async () => {
    const { rest } = await sending(2);
    const db = await testDb();
    await db.execute(sql`update "restaurant" set paused_at = now() where id = ${rest.id}`);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs).toHaveLength(0);
    expect(await sentTo()).toEqual([]);
  });

  it('self-heals a sending campaign that has no run', async () => {
    // A crash between promotion and ensureRun leaves this. The drain repairs
    // it on the same code path rather than needing its own recovery job.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.runs[0].sent).toBe(1);
    // This crash gets a run, not a repair — the other branch of the same check.
    expect(tick.repaired).toBe(0);
    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.campaignId).toBe(broadcast.id);
    expect(run.plannedRecipients).toBe(1);
  });

  it('completes a crashed campaign flip instead of starting a second run', async () => {
    // The two-step close is not atomic: `fanOutRun` CASes the run to `done`,
    // then `drainRun` flips the campaign to `sent`. A Worker dying between the
    // two leaves the campaign `sending` with no live run — the exact state a
    // promotion crash leaves, except a `done` run exists. The repair must
    // finish the flip, not create run 2: an announcement has no offer
    // anti-join, so a second run would re-mail the entire list.
    const { broadcast, run, customers, rest } = await sending(2);
    const db = await testDb();
    const finishedAt = new Date('2026-07-30T12:00:00Z');
    await db
      .update(campaignRun)
      .set({ status: 'done', finishedAt })
      .where(eq(campaignRun.id, run.id));
    // Everyone was already mailed by run 1; only the campaign flip is missing.
    for (const c of customers) {
      await makeMessage(
        {
          restaurantId: rest.id,
          customerId: c.id,
          campaignId: broadcast.id,
          runId: run.id,
          recipient: c.email
        },
        { status: 'sent' }
      );
    }

    const tick = await runDueBroadcasts(ORIGIN);

    // Nobody re-mailed, no second run — the tick only finished the bookkeeping.
    expect(tick.runs).toHaveLength(0);
    expect(await sentTo()).toEqual([]);
    // A repaired campaign drains nothing, so `repaired` is the only trace it
    // leaves in the summary the cron endpoint logs and returns.
    expect(tick.repaired).toBe(1);
    expect(await db.select().from(campaignRun)).toHaveLength(1);
    const [c] = await db.select().from(campaign).where(eq(campaign.id, broadcast.id));
    expect(c.status).toBe('sent');
    // Stamped with when the send actually completed, not when the repair ran.
    expect(c.sentAt).toEqual(finishedAt);
  });

  it('promotes a scheduled broadcast and drains it in the same tick', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(-0.1) });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.promoted).toBe(1);
    expect(tick.runs[0].sent).toBe(1);
  });
});

describe('the stale-claim sweep', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** Ages a claim past the sweep window; the sweep measures with SQL now(). */
  async function age(messageId: string, minutes: number) {
    const db = await testDb();
    await db.execute(
      sql`update "message" set created_at = now() - make_interval(mins => ${minutes}) where id = ${messageId}`
    );
  }

  it('settles a broadcast claim its Worker abandoned, letting the run finish', async () => {
    const { rest, broadcast, run, customers } = await sending(1);
    const db = await testDb();
    const [claim] = await db
      .insert(message)
      .values({
        restaurantId: rest.id,
        customerId: customers[0].id,
        campaignId: broadcast.id,
        runId: run.id,
        channel: 'email',
        kind: 'initial',
        recipient: customers[0].email,
        status: 'pending'
      })
      .returning();
    await age(claim.id, STALE_PENDING_MINUTES + 1);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(1);
    const [after] = await db.select().from(message).where(eq(message.id, claim.id));
    expect(after.status).toBe('failed');
    expect(after.error).toBe('abandoned mid-send');
    // ...and with nothing left in flight, the run closes.
    expect(tick.runs[0].finished).toBe(true);
  });

  it('settles an abandoned reminder too, which belongs to no run at all', async () => {
    // The sweep used to be scoped to broadcast claims. A reminder whose Worker
    // died stayed `pending` forever — and since the sequence tests whether a
    // row exists rather than what it says, that guest never got that stage
    // again, and nothing surfaced it.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    const db = await testDb();
    const [claim] = await db
      .insert(message)
      .values({
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: welcome.id,
        offerId: off.id,
        channel: 'email',
        kind: 'reminder',
        recipient: cust.email,
        status: 'pending'
      })
      .returning();
    await age(claim.id, STALE_PENDING_MINUTES + 1);

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(1);
    const [after] = await db.select().from(message).where(eq(message.id, claim.id));
    expect(after.status).toBe('failed');
  });

  it('leaves a claim that is merely still in flight alone', async () => {
    const { rest, broadcast, run, customers } = await sending(1);
    const db = await testDb();
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: customers[0].id,
        campaignId: broadcast.id,
        runId: run.id,
        recipient: customers[0].email
      },
      { status: 'pending' }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(0);
    const [row] = await db.select().from(message);
    expect(row.status).toBe('pending');
  });
});

describe('retiring cancelled runs', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** A cancelled offer drop with one guest — the state after "Stop sending". */
  async function cancelled(finishedAt = new Date()) {
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'cancelled',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id, { status: 'cancelled', finishedAt });
    const cust = await makeCustomer(rest.id);
    return { rest, broadcast, run, cust };
  }

  it('retires an offer whose claim settles failed only after the cancel', async () => {
    // The cancel's own sweep is a snapshot, and it rightly spares a `pending`
    // claim — the mail may land. This is the tail of that decision: the claim
    // was actually abandoned, the stale sweep settles it `failed` fifteen
    // minutes later, and the guest is back to holding a code that can never be
    // resent. One tick reconciles both halves in order — sweep first, then the
    // retire pass — so the offer is freed in the same invocation.
    const { run, cust, rest } = await cancelled();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: run.campaignId,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: run.campaignId,
        offerId: off.id,
        runId: run.id,
        recipient: cust.email
      },
      {
        status: 'pending',
        createdAt: new Date(Date.now() - (STALE_PENDING_MINUTES + 1) * 60_000)
      }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.swept).toBe(1);
    expect(tick.retired).toBe(1);
    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('deletes an orphan left after the cancel snapshot, e.g. by a 429 refund', async () => {
    // releaseClaim deletes the claim row; if that happens after the cancel's
    // sweep already ran, the offer is uncited again with nothing left to adopt
    // it. The next tick's pass picks it up.
    const { run, cust, rest } = await cancelled();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: run.campaignId,
      runId: run.id
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.retired).toBe(1);
    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.id, off.id))).toHaveLength(0);
  });

  it('keeps a delivered offer intact even when the bounce-shaped flip lands late', async () => {
    // The webhook can fail a spared `sent` row hours after the cancel. When
    // that row carries evidence of receipt — here a complaint, which
    // presupposes delivery — the guest has the code, and the re-run must be
    // exactly as careful as the original sweep.
    const { run, cust, rest } = await cancelled();
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: run.campaignId,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: run.campaignId,
        offerId: off.id,
        runId: run.id,
        recipient: cust.email
      },
      {
        status: 'failed',
        error: 'email.complained',
        sentAt: new Date(),
        deliveredAt: new Date()
      }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.retired).toBe(0);
    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after.expiresAt.getTime()).toBe(off.expiresAt.getTime());
  });

  it('retires a run a drain closed done just as its campaign was cancelled', async () => {
    // The losing side of the close race, written as its interleaving: the
    // cancel flips the campaign, a drain wins finishIfDrained (running→done)
    // before the cancel's run update lands, and the drain's own flip to `sent`
    // is then correctly rejected. Result: cancelled campaign, done run — a
    // state neither statement's winner ever swept. The pass keys on the
    // campaign, so the bounced guest is still freed.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'cancelled',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id, { status: 'done', finishedAt: new Date() });
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage(
      {
        restaurantId: rest.id,
        customerId: cust.id,
        campaignId: broadcast.id,
        offerId: off.id,
        runId: run.id,
        recipient: cust.email
      },
      { status: 'failed', error: 'email.bounced: Permanent/General', sentAt: new Date() }
    );

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.retired).toBe(1);
    const db = await testDb();
    const [after] = await db.select().from(offer).where(eq(offer.id, off.id));
    expect(after.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('completes a cancel that crashed between its two updates, then retires', async () => {
    // Campaign cancelled, run still running, finishedAt null: the cancel died
    // between its statements. No drain ever selects this run again — the drain
    // wants a `sending` campaign — so without this repair it would sit
    // `running` forever and its orphans with it. The missing `finishedAt` is
    // also why the freshness window cannot apply: broken has no age.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'cancelled',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id, { status: 'running' });
    const cust = await makeCustomer(rest.id);
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.retired).toBe(1);
    const db = await testDb();
    const [runAfter] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(runAfter.status).toBe('cancelled');
    expect(runAfter.finishedAt).toBeInstanceOf(Date);
    expect(await db.select().from(offer).where(eq(offer.id, off.id))).toHaveLength(0);
  });

  it('leaves runs cancelled beyond the window to natural expiry', async () => {
    // The pass is bounded on purpose: past RETIRE_CANCELLED_HOURS every late
    // transition has long since settled, and whatever slips through keeps the
    // backstop the system always had — the offer lapses on its own schedule.
    const { run, cust, rest } = await cancelled(daysFromNow(-2));
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: run.campaignId,
      runId: run.id
    });

    const tick = await runDueBroadcasts(ORIGIN);

    expect(tick.retired).toBe(0);
    const db = await testDb();
    expect(await db.select().from(offer).where(eq(offer.id, off.id))).toHaveLength(1);
  });
});
