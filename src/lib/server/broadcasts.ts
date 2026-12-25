import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { gsm7, sendsEmail, sendsSms, septets } from '#lib/sms.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offerTemplate,
  restaurant,
  type Channels,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { configuredChannels, reachableOn, restaurantAutomates } from '#lib/server/eligibility.js';
import { sendBudget, type SendBudget } from '#lib/server/delivery.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { driveRun, type BatchCounts, type DriveResult } from '#lib/server/runs.js';
import { smsBodyBudget } from '#lib/server/sms/templates.js';
import { parseDateTimeLocalInZone } from '#lib/server/time.js';

/**
 * One-off campaigns ("broadcasts"): a written message to a restaurant's list, with one gift or
 * none. A draft is edited until it starts; starting (now, or at its scheduled time) moves it to
 * `sending` and opens its run in one transaction, and the run's batches do the rest. Every
 * function takes the restaurant first and scopes its lookups by it.
 */

/** Broadcasts a restaurant may start in a day, charged as a draft first leaves draft. */
export const SENDS_PER_DAY = 10;
/** A runaway guard, not a product limit. */
export const MAX_RECIPIENTS = 20_000;

const MAX_SUBJECT = 150;
const MAX_BODY = 4_000;
const EDITABLE = ['draft', 'scheduled'] as const;
const CHANNELS: readonly Channels[] = ['email', 'both', 'sms'];

/** The composer's fields as posted. `templateId` is '' for an announcement. */
export interface BroadcastInput {
  name: string;
  channels: string;
  subject: string;
  body: string;
  smsBody: string;
  templateId: string;
}

export type BroadcastField = keyof BroadcastInput | 'form';
export type Problems = { problems: [BroadcastField, string][] };

/** A library gift a broadcast may carry: the restaurant's own, outside any automation, live. */
async function libraryGift(restaurantId: string, templateId: string) {
  const [row] = await db()
    .select({ id: offerTemplate.id, promoCode: offerTemplate.promoCode })
    .from(offerTemplate)
    .where(
      and(
        eq(offerTemplate.id, templateId),
        eq(offerTemplate.restaurantId, restaurantId),
        isNull(offerTemplate.campaignId),
        isNull(offerTemplate.retiredAt),
      ),
    )
    .limit(1);
  return row;
}

/**
 * Creates a draft, or rewrites a draft or a schedule that has not started. Email fields are
 * checked only when email is on, texts only when texts are; anything but a known channel
 * reads as email, so a typo never starts texting a list. `origin` sizes the text's budget.
 */
export async function saveBroadcast(
  r: Pick<Restaurant, 'id' | 'name'>,
  input: BroadcastInput,
  origin: string,
  campaignId?: string,
): Promise<{ id: string } | Problems> {
  const channels = CHANNELS.find((c) => c === input.channels) ?? 'email';
  const problems: [BroadcastField, string][] = [];
  const gift = input.templateId ? await libraryGift(r.id, input.templateId) : null;
  if (input.templateId && !gift) problems.push(['templateId', 'Choose a gift from your list.']);
  if (!input.name.trim()) problems.push(['name', 'Name this campaign, so you can find it later.']);
  if (sendsEmail(channels)) {
    if (!input.subject.trim()) problems.push(['subject', 'Write a subject line.']);
    else if (input.subject.length > MAX_SUBJECT) {
      problems.push(['subject', `Keep the subject to ${MAX_SUBJECT} characters or fewer.`]);
    }
    if (!input.body.trim()) problems.push(['body', 'Write the email.']);
    else if (input.body.length > MAX_BODY) {
      problems.push(['body', `Keep the email to ${MAX_BODY} characters or fewer.`]);
    }
  }
  if (sendsSms(channels)) {
    const budget = smsBodyBudget({
      restaurantName: r.name,
      origin,
      hasOffer: Boolean(gift),
      promoCode: gift?.promoCode,
    });
    const used = septets(gsm7(input.smsBody));
    if (!input.smsBody.trim()) problems.push(['smsBody', 'Write the text message.']);
    else if (used > budget) {
      problems.push([
        'smsBody',
        `Shorten the text by ${used - budget} characters. It has to fit one message with your name, the link, the code and the STOP notice.`,
      ]);
    }
  }
  if (problems.length) return { problems };

  const values = {
    name: input.name.trim(),
    channels,
    subject: input.subject.trim(),
    body: input.body.trim(),
    smsBody: input.smsBody.trim(),
    templateId: gift?.id ?? null,
  };
  if (!campaignId) {
    const [created] = await db()
      .insert(campaign)
      .values({ restaurantId: r.id, type: 'broadcast', status: 'draft', ...values })
      .returning({ id: campaign.id });
    return created;
  }
  // Checked in the update itself, so a save cannot land on a broadcast that started since.
  const [saved] = await db()
    .update(campaign)
    .set(values)
    .where(and(ownBroadcast(r.id, campaignId), inArray(campaign.status, EDITABLE)))
    .returning({ id: campaign.id });
  return (
    saved ?? { problems: [['form', 'This campaign has started, so it can no longer be edited.']] }
  );
}

function ownBroadcast(restaurantId: string, campaignId: string) {
  return and(
    eq(campaign.id, campaignId),
    eq(campaign.restaurantId, restaurantId),
    eq(campaign.type, 'broadcast'),
  );
}

/** Deletes a draft. Anything that has been scheduled or sent is history and stays. */
export async function deleteDraft(restaurantId: string, campaignId: string): Promise<boolean> {
  const deleted = await db()
    .delete(campaign)
    .where(and(ownBroadcast(restaurantId, campaignId), eq(campaign.status, 'draft')))
    .returning({ id: campaign.id });
  return deleted.length > 0;
}

/**
 * Who a broadcast would reach now: every guest reachable on a channel it uses. Offers a guest
 * already holds play no part, since an offer never expires.
 */
export async function audienceSize(restaurantId: string, channels: Channels): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), reachableOn(channels)));
  return row.n;
}

export type StartRefusal =
  | 'not-startable'
  | 'paused'
  | 'demo'
  | 'gift-retired'
  | 'unconfigured'
  | 'no-recipients'
  | 'too-many-recipients'
  | 'rate-limited'
  | 'invalid-time'
  | 'past-schedule';

/** What each refusal tells the owner. */
export const START_MESSAGES: Record<StartRefusal, string> = {
  'not-startable': 'This campaign has already been sent or stopped.',
  paused: 'This restaurant is paused, so nothing automated is going out.',
  demo: 'The demo restaurant never sends campaigns: its guests are real visitors.',
  'gift-retired': 'The gift on this campaign has been retired. Choose another and save.',
  unconfigured: 'This site cannot send on this campaign’s channels yet. Ask your operator.',
  'no-recipients': 'There is nobody to send to yet: your list is empty.',
  'too-many-recipients': `This list is larger than one campaign can send to (${MAX_RECIPIENTS.toLocaleString('en-US')}).`,
  'rate-limited': `That is ${SENDS_PER_DAY} campaigns today already. You can send more tomorrow.`,
  'invalid-time': 'Enter a valid send time.',
  'past-schedule': 'Choose a send time in the future.',
};

export type StartOutcome =
  | { status: 'refused'; reason: StartRefusal }
  | { status: 'scheduled'; scheduledFor: Date }
  | { status: 'started'; runId: string; recipients: number; progress: DriveResult };

type Checked = { recipients: number; fromDraft: boolean } | { refused: StartRefusal };

/** Every rule a start must pass, before anything is written. Charges the day's allowance last. */
async function startable(r: Restaurant, campaignId: string): Promise<Checked> {
  const [found] = await db()
    .select({
      status: campaign.status,
      channels: campaign.channels,
      templateId: campaign.templateId,
    })
    .from(campaign)
    .where(ownBroadcast(r.id, campaignId))
    .limit(1);
  if (!found || !EDITABLE.some((s) => s === found.status)) return { refused: 'not-startable' };
  if (r.pausedAt) return { refused: 'paused' };
  if (r.isDemo) return { refused: 'demo' };
  if (found.templateId && !(await libraryGift(r.id, found.templateId))) {
    return { refused: 'gift-retired' };
  }
  const configured = configuredChannels();
  if (
    !(sendsEmail(found.channels) && configured.email) &&
    !(sendsSms(found.channels) && configured.sms)
  ) {
    return { refused: 'unconfigured' };
  }
  const recipients = await audienceSize(r.id, found.channels);
  if (recipients === 0) return { refused: 'no-recipients' };
  if (recipients > MAX_RECIPIENTS) return { refused: 'too-many-recipients' };
  // Moving a schedule, or sending a scheduled broadcast now, is the same start: charged once.
  const fromDraft = found.status === 'draft';
  if (fromDraft && !(await consumeRateLimit(`broadcast:day:${r.id}`, SENDS_PER_DAY, 86_400))) {
    return { refused: 'rate-limited' };
  }
  return { recipients, fromDraft };
}

/**
 * Schedules a draft (or moves a schedule) to `when`, a `datetime-local` value on the
 * restaurant's clock. The hourly job starts it once the time has passed.
 */
export async function scheduleBroadcast(
  r: Restaurant,
  campaignId: string,
  when: string,
  now = new Date(),
): Promise<StartOutcome> {
  const scheduledFor = parseDateTimeLocalInZone(when, r.timezone);
  if (!scheduledFor) return { status: 'refused', reason: 'invalid-time' };
  if (scheduledFor <= now) return { status: 'refused', reason: 'past-schedule' };
  const checked = await startable(r, campaignId);
  if ('refused' in checked) return { status: 'refused', reason: checked.refused };
  const [moved] = await db()
    .update(campaign)
    .set({ status: 'scheduled', scheduledFor })
    .where(and(ownBroadcast(r.id, campaignId), inArray(campaign.status, EDITABLE)))
    .returning({ id: campaign.id });
  return moved
    ? { status: 'scheduled', scheduledFor }
    : { status: 'refused', reason: 'not-startable' };
}

/**
 * Starts a draft or a schedule now: `sending` and its run in one transaction, then the run's
 * first batch queued (or, with no queue, batches sent here until `deadline`). Of two
 * concurrent starts the compare-and-set lets one through.
 */
export async function sendNow(
  r: Restaurant,
  campaignId: string,
  { origin, deadline }: { origin: string; deadline: number },
): Promise<StartOutcome> {
  const checked = await startable(r, campaignId);
  if ('refused' in checked) return { status: 'refused', reason: checked.refused };
  const runId = await begin(campaignId, checked.recipients, [...EDITABLE]);
  if (!runId) return { status: 'refused', reason: 'not-startable' };
  const progress = await driveRun(runId, { origin, deadline });
  return { status: 'started', runId, recipients: checked.recipients, progress };
}

/** Moves the campaign to `sending` from one of `from` and opens its run, or nothing at all. */
async function begin(
  campaignId: string,
  recipients: number,
  from: ('draft' | 'scheduled')[],
): Promise<string | null> {
  return db().transaction(async (tx) => {
    const [moved] = await tx
      .update(campaign)
      .set({ status: 'sending', scheduledFor: null })
      .where(and(eq(campaign.id, campaignId), inArray(campaign.status, from)))
      .returning({ id: campaign.id });
    if (!moved) return null;
    const [run] = await tx
      .insert(campaignRun)
      .values({ campaignId, plannedRecipients: recipients })
      .returning({ id: campaignRun.id });
    return run.id;
  });
}

/**
 * Stops a scheduled or sending broadcast and its live run in one statement, so no crash can
 * leave a run `running` under a stopped campaign. A batch already sending finishes; the next
 * sends nothing. Guests already reached keep their message and offer.
 */
export async function cancelBroadcast(restaurantId: string, campaignId: string): Promise<boolean> {
  const [row] = await db().execute<{ n: number }>(
    sql`
      with stopped as (
        update ${campaign} set "status" = 'cancelled'
        where ${campaign.id} = ${campaignId} and ${campaign.restaurantId} = ${restaurantId}
          and ${campaign.type} = 'broadcast' and ${campaign.status} in ('scheduled', 'sending')
        returning ${campaign.id}
      ), run as (
        update ${campaignRun} set "status" = 'cancelled', "finished_at" = now()
        from stopped
        where ${campaignRun.campaignId} = stopped."id" and ${campaignRun.status} = 'running'
      )
      select count(*)::int as "n" from stopped
    `,
    'objects',
  );
  return row.n > 0;
}

/** A run left without a batch this long is picked up again by the hourly job. */
const STALLED_MINUTES = 10;

/**
 * The hourly job's part: starts every schedule whose time has come, then moves every broadcast
 * run that has stalled (its queue message lost, its texts capped, its restaurant paused and
 * resumed). A paused restaurant's schedule waits for it. A schedule that fails a start's other
 * checks (a retired gift, no provider, nobody or too many to send to) goes back to draft, where
 * the owner sees the refusal's reason when they schedule it again; it is never retried.
 */
export async function startDueBroadcasts({
  now,
  origin,
  deadline,
  budget = sendBudget(),
}: {
  now: Date;
  origin: string;
  deadline: number;
  budget?: SendBudget;
}): Promise<Record<string, number>> {
  const counts: Record<string, number> = { started: 0, refused: 0, resumed: 0, queued: 0 };
  const due = await db()
    .select({ id: campaign.id, restaurant })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'scheduled'),
        lte(campaign.scheduledFor, now),
        restaurantAutomates(),
      ),
    );
  const started: string[] = [];
  for (const c of due) {
    // A scheduled broadcast left draft when it was scheduled, so this charges no start.
    const checked = await startable(c.restaurant, c.id);
    if ('refused' in checked) {
      const [unscheduled] = await db()
        .update(campaign)
        .set({ status: 'draft', scheduledFor: null })
        .where(and(eq(campaign.id, c.id), eq(campaign.status, 'scheduled')))
        .returning({ id: campaign.id });
      if (unscheduled) counts.refused += 1;
      continue;
    }
    const runId = await begin(c.id, checked.recipients, ['scheduled']);
    if (runId) started.push(runId);
  }
  counts.started = started.length;

  const stalled = await db()
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .where(
      and(
        eq(campaignRun.status, 'running'),
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'sending'),
        restaurantAutomates(),
        sql`coalesce((select max(${message.createdAt}) from ${message} where ${message.runId} = ${campaignRun.id}), ${campaignRun.startedAt}) < ${new Date(now.getTime() - STALLED_MINUTES * 60_000).toISOString()}::timestamptz`,
      ),
    );
  counts.resumed = stalled.length;

  for (const runId of [...started, ...stalled.map((s) => s.id)]) {
    if (Date.now() >= deadline || budget.left <= 0) {
      counts.stopped = 1;
      break;
    }
    const { status, ...sent } = await driveRun(runId, { origin, deadline, budget });
    if (status === 'queued') counts.queued += 1;
    if (status === 'more') counts.stopped = 1;
    for (const [key, n] of Object.entries(sent) as [keyof BatchCounts, number][]) {
      counts[key] = (counts[key] ?? 0) + n;
    }
  }
  return counts;
}
