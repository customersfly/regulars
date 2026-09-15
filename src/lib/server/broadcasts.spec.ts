import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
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
import {
  broadcastStopped,
  campaignsNeedingDrain,
  cancelBroadcast,
  countRecipients,
  deleteBroadcast,
  deleteTemplate,
  ensureRun,
  promoteScheduled,
  saveBroadcast,
  SENDS_PER_DAY,
  startBroadcast
} from './broadcasts';
import { campaign, campaignRun, offer } from './db/schema';
import { consumeRateLimit } from './rate-limit';

async function statusOf(campaignId: string) {
  const db = await testDb();
  const [row] = await db.select().from(campaign).where(eq(campaign.id, campaignId));
  return row;
}

describe('countRecipients', () => {
  beforeEach(resetDb);

  it('counts the opted-in guests', async () => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    await makeCustomer(rest.id);
    await makeCustomer(rest.id, { emailOptedOutAt: new Date() });

    expect(await countRecipients(rest.id)).toBe(2);
  });

  it('freezes the audience at a moment, so mid-drain signups do not join', async () => {
    // Otherwise the run has no terminating set and the progress bar keeps chasing.
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { createdAt: daysFromNow(-2) });
    await makeCustomer(rest.id, { createdAt: daysFromNow(1) });

    expect(await countRecipients(rest.id)).toBe(2);
    expect(await countRecipients(rest.id, { before: new Date() })).toBe(1);
  });

  it('counts a guest already holding an offer — nothing about offers narrows the audience', async () => {
    // Offers never expire, so skipping holders would exclude them permanently.
    // The run's message claim is the dedup.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const holder = await makeCustomer(rest.id);
    await makeCustomer(rest.id); // empty-handed
    await makeOffer({ restaurantId: rest.id, customerId: holder.id, campaignId: welcome.id });

    expect(await countRecipients(rest.id)).toBe(2);
  });
});

describe('saveBroadcast', () => {
  beforeEach(resetDb);

  const input = {
    name: 'Tuesday',
    channels: 'email' as const,
    smsBody: '',
    subject: 'Come in',
    body: 'We miss you.',
    templateId: null
  };

  it('creates a draft and then edits it in place', async () => {
    const rest = await makeRestaurant();
    const created = await saveBroadcast(rest.id, input);
    expect(created.ok).toBe(true);
    const id = created.ok ? created.id : '';

    const again = await saveBroadcast(rest.id, { ...input, subject: 'Changed' }, id);
    expect(again).toEqual({ ok: true, id });
    expect((await statusOf(id)).subject).toBe('Changed');
  });

  it('refuses to edit a broadcast that is already going out', async () => {
    // The ledger cites this campaign's copy.
    const rest = await makeRestaurant();
    const sending = await makeBroadcast(rest.id, { status: 'sending' });
    const refused = { ok: false, reason: 'not-editable' };
    expect(await saveBroadcast(rest.id, input, sending.id)).toEqual(refused);

    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await saveBroadcast(rest.id, input, sent.id)).toEqual(refused);
  });

  it('refuses a template belonging to another restaurant', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const stolen = await makeTemplate(theirs.id);

    await expect(saveBroadcast(mine.id, { ...input, templateId: stolen.id })).resolves.toEqual({
      ok: false,
      reason: 'not-editable'
    });
  });
});

describe('deleteBroadcast', () => {
  beforeEach(resetDb);

  it('deletes a draft only', async () => {
    const rest = await makeRestaurant();
    const draft = await makeBroadcast(rest.id);
    expect(await deleteBroadcast(rest.id, draft.id)).toBe(true);

    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await deleteBroadcast(rest.id, sent.id)).toBe(false);
  });

  it('refuses another restaurant’s draft', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const draft = await makeBroadcast(theirs.id);
    expect(await deleteBroadcast(mine.id, draft.id)).toBe(false);
  });
});

describe('the offer library', () => {
  beforeEach(resetDb);

  it('deletes a template no broadcast has used', async () => {
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    expect(await deleteTemplate(rest.id, template.id)).toBe(true);
  });

  it('refuses to delete a template a broadcast is built on', async () => {
    // The RESTRICT foreign key enforces it; the function turns the violation into `false`.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    await makeBroadcast(rest.id, { templateId: template.id });

    expect(await deleteTemplate(rest.id, template.id)).toBe(false);
  });

  it('refuses another restaurant’s template', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    const template = await makeTemplate(theirs.id);

    expect(await deleteTemplate(mine.id, template.id)).toBe(false);
  });
});

describe('ensureRun', () => {
  beforeEach(resetDb);

  it('creates a run when there is none', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const id = await ensureRun(broadcast.id, 42);

    const db = await testDb();
    const [run] = await db.select().from(campaignRun).where(eq(campaignRun.id, id));
    expect(run.status).toBe('running');
    expect(run.plannedRecipients).toBe(42);
  });

  it('returns the live run rather than starting a second one', async () => {
    // The drain calls it every tick to self-heal a runless `sending` campaign.
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const first = await ensureRun(broadcast.id, 10);
    const second = await ensureRun(broadcast.id, 99);
    expect(second).toBe(first);

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  it('starts a new run once the previous one has finished', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const done = await makeRun(broadcast.id, { status: 'done' });
    const fresh = await ensureRun(broadcast.id, 5);
    expect(fresh).not.toBe(done.id);
  });
});

describe('startBroadcast', () => {
  beforeEach(resetDb);

  async function ready() {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);
    return { rest, broadcast };
  }

  it('sends now: the campaign starts sending and gets a run sized to the audience', async () => {
    const { rest, broadcast } = await ready();
    await makeCustomer(rest.id);

    const result = await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });
    expect(result).toEqual({ ok: true, scheduled: false });
    expect((await statusOf(broadcast.id)).status).toBe('sending');

    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.plannedRecipients).toBe(2);
  });

  it('schedules for later without starting a run', async () => {
    const { rest, broadcast } = await ready();
    const when = daysFromNow(1);

    expect(
      await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id, scheduledFor: when })
    ).toEqual({ ok: true, scheduled: true });

    const row = await statusOf(broadcast.id);
    expect(row.status).toBe('scheduled');
    expect(row.scheduledFor).toEqual(when);

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(0);
  });

  it('refuses a schedule in the past rather than silently sending now', async () => {
    const { rest, broadcast } = await ready();
    expect(
      await startBroadcast({
        restaurantId: rest.id,
        campaignId: broadcast.id,
        scheduledFor: daysFromNow(-1)
      })
    ).toEqual({ ok: false, reason: 'past-schedule' });
    expect((await statusOf(broadcast.id)).status).toBe('draft');
  });

  it('lets only one of two submissions start the same broadcast', async () => {
    // The compare-and-set. PGlite is single-connection, so this is written sequentially.
    const { rest, broadcast } = await ready();
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: true,
      scheduled: false
    });
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'not-startable'
    });

    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(1);
  });

  it('puts the broadcast back to draft when it is over the daily limit', async () => {
    // The compensating write: neon-http has no transaction to roll back.
    const { rest, broadcast } = await ready();
    for (let i = 0; i < SENDS_PER_DAY; i++) {
      await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400);
    }

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'rate-limited'
    });

    const row = await statusOf(broadcast.id);
    expect(row.status).toBe('draft');
    expect(row.scheduledFor).toBeNull();
    const db = await testDb();
    expect(await db.select().from(campaignRun)).toHaveLength(0);
  });

  it('does not spend an allowance on a broadcast that never started', async () => {
    // The loser of a double-click must not burn one of the day's sends.
    const { rest, broadcast } = await ready();
    await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });
    await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id });

    // One send consumed, so SENDS_PER_DAY - 1 remain.
    for (let i = 0; i < SENDS_PER_DAY - 1; i++) {
      expect(await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400)).toBe(true);
    }
    expect(await consumeRateLimit(`broadcast:${rest.id}:send`, SENDS_PER_DAY, 86_400)).toBe(false);
  });

  it.each([
    ['paused', async () => ({ pausedAt: new Date() })],
    ['demo', async () => ({ isDemo: true })]
  ])('refuses to start from a %s restaurant', async (reason, over) => {
    const rest = await makeRestaurant(await over());
    await makeCustomer(rest.id);
    const broadcast = await makeBroadcast(rest.id);

    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason
    });
    expect((await statusOf(broadcast.id)).status).toBe('draft');
  });

  it('refuses when there is nobody to send to', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id);
    expect(await startBroadcast({ restaurantId: rest.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'no-recipients'
    });
  });

  it('plans an offer drop for the whole list, offer holders included', async () => {
    // Offers never expire, so there is no "live offer" state to skip a guest on.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id);
    const holder = await makeCustomer(rest.id);
    await makeCustomer(rest.id);
    await makeOffer({ restaurantId: rest.id, customerId: holder.id, campaignId: welcome.id });
    const template = await makeTemplate(rest.id);
    const drop = await makeBroadcast(rest.id, { templateId: template.id });

    await startBroadcast({ restaurantId: rest.id, campaignId: drop.id });

    const db = await testDb();
    const [run] = await db.select().from(campaignRun);
    expect(run.plannedRecipients).toBe(2);
  });

  it('refuses another restaurant’s broadcast', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeCustomer(theirs.id);
    const broadcast = await makeBroadcast(theirs.id);

    expect(await startBroadcast({ restaurantId: mine.id, campaignId: broadcast.id })).toEqual({
      ok: false,
      reason: 'not-startable'
    });
  });
});

describe('cancelBroadcast', () => {
  beforeEach(resetDb);

  it('stops the campaign and its live run together', async () => {
    const rest = await makeRestaurant();
    const broadcast = await makeBroadcast(rest.id, { status: 'sending' });
    const run = await makeRun(broadcast.id);

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);
    expect((await statusOf(broadcast.id)).status).toBe('cancelled');

    const db = await testDb();
    const [after] = await db.select().from(campaignRun).where(eq(campaignRun.id, run.id));
    expect(after.status).toBe('cancelled');
    expect(after.finishedAt).toBeInstanceOf(Date);
  });

  it('leaves the run’s offers exactly as minted', async () => {
    // An offer never expires and blocks nothing, so a stranded one costs the guest nothing.
    const rest = await makeRestaurant();
    const template = await makeTemplate(rest.id);
    const broadcast = await makeBroadcast(rest.id, {
      status: 'sending',
      templateId: template.id
    });
    const run = await makeRun(broadcast.id);
    const mailed = await makeCustomer(rest.id);
    const stranded = await makeCustomer(rest.id);

    const mailedOffer = await makeOffer({
      restaurantId: rest.id,
      customerId: mailed.id,
      campaignId: broadcast.id,
      runId: run.id
    });
    await makeMessage({
      restaurantId: rest.id,
      customerId: mailed.id,
      campaignId: broadcast.id,
      offerId: mailedOffer.id,
      runId: run.id,
      recipient: mailed.email
    });
    // An orphan — minted, never claimed (a crash, or a 429 refund).
    const orphan = await makeOffer({
      restaurantId: rest.id,
      customerId: stranded.id,
      campaignId: broadcast.id,
      runId: run.id
    });

    expect(await cancelBroadcast(rest.id, broadcast.id)).toBe(true);

    const db = await testDb();
    const [keptMailed] = await db.select().from(offer).where(eq(offer.id, mailedOffer.id));
    // The builder hands back the gifts alongside the row; only the row is compared.
    const { items: _mailedGifts, ...mintedMailed } = mailedOffer;
    expect(keptMailed).toEqual(mintedMailed);
    const [keptOrphan] = await db.select().from(offer).where(eq(offer.id, orphan.id));
    const { items: _orphanGifts, ...mintedOrphan } = orphan;
    expect(keptOrphan).toEqual(mintedOrphan);
  });

  it('refuses to cancel one that has already finished', async () => {
    const rest = await makeRestaurant();
    const sent = await makeBroadcast(rest.id, { status: 'sent' });
    expect(await cancelBroadcast(rest.id, sent.id)).toBe(false);
  });

  it('cancels a schedule that has not started', async () => {
    const rest = await makeRestaurant();
    const scheduled = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(1)
    });
    expect(await cancelBroadcast(rest.id, scheduled.id)).toBe(true);
  });
});

describe('promoteScheduled', () => {
  beforeEach(resetDb);

  it('promotes a broadcast whose time has come, and leaves the future alone', async () => {
    const rest = await makeRestaurant();
    const due = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(-0.1)
    });
    const later = await makeBroadcast(rest.id, {
      status: 'scheduled',
      scheduledFor: daysFromNow(1)
    });

    expect(await promoteScheduled(new Date())).toBe(1);
    expect((await statusOf(due.id)).status).toBe('sending');
    expect((await statusOf(later.id)).status).toBe('scheduled');
  });

  it('promotes each broadcast once, so a second tick finds nothing', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(-0.1) });

    expect(await promoteScheduled(new Date())).toBe(1);
    expect(await promoteScheduled(new Date())).toBe(0);
  });
});

describe('campaignsNeedingDrain', () => {
  beforeEach(resetDb);

  it('offers a sending campaign that has no run yet, ahead of one already going', async () => {
    // NULLS FIRST: Postgres sorts NULLs last in ASC by default.
    const rest = await makeRestaurant();
    const started = await makeBroadcast(rest.id, { status: 'sending' });
    await makeRun(started.id, { startedAt: daysFromNow(-1) });
    const runless = await makeBroadcast(rest.id, { status: 'sending' });

    const work = await campaignsNeedingDrain(10);
    expect(work.map((w) => w.campaignId)).toEqual([runless.id, started.id]);
  });

  it('ignores anything that is not actively sending', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'draft' });
    await makeBroadcast(rest.id, { status: 'scheduled', scheduledFor: daysFromNow(1) });
    await makeBroadcast(rest.id, { status: 'sent' });
    await makeBroadcast(rest.id, { status: 'cancelled' });

    expect(await campaignsNeedingDrain(10)).toHaveLength(0);
  });

  it('ignores paused and demo restaurants', async () => {
    const paused = await makeRestaurant({ pausedAt: new Date() });
    await makeBroadcast(paused.id, { status: 'sending' });
    const demo = await makeRestaurant({ isDemo: true });
    await makeBroadcast(demo.id, { status: 'sending' });

    expect(await campaignsNeedingDrain(10)).toHaveLength(0);
  });

  it('honours its limit', async () => {
    const rest = await makeRestaurant();
    await makeBroadcast(rest.id, { status: 'sending' });
    await makeBroadcast(rest.id, { status: 'sending' });
    await makeBroadcast(rest.id, { status: 'sending' });

    expect(await campaignsNeedingDrain(2)).toHaveLength(2);
  });
});

describe('broadcastStopped', () => {
  it('permits a resend from an automation, a send in flight, and one that finished', () => {
    expect(broadcastStopped('active', null)).toBe(false);
    expect(broadcastStopped('sending', 'running')).toBe(false);
    expect(broadcastStopped('sent', 'done')).toBe(false);
  });

  it('stops a cancelled campaign or a cancelled run', () => {
    expect(broadcastStopped('cancelled', null)).toBe(true);
    expect(broadcastStopped('sent', 'cancelled')).toBe(true);
  });

  it('is an allowlist, so a status nobody has thought of yet stops it', () => {
    expect(broadcastStopped('draft', null)).toBe(true);
    expect(broadcastStopped('scheduled', null)).toBe(true);
    expect(broadcastStopped('some-future-status', null)).toBe(true);
    expect(broadcastStopped('sending', 'some-future-run-status')).toBe(true);
  });
});
