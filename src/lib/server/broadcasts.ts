import { and, count, desc, eq, gt, inArray, isNotNull, isNull, like, lte, ne, notExists, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from './db';
import { campaign, campaignRun, customer, message, offer, offerTemplate, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { broadcastEmail } from './email/templates/broadcast';
import { offerExpiry } from './offers';
import { emailEligible, isPaused, reachableOn, sendsEmail, sendsSms, smsEligible } from './sending';
import { consumeRateLimit } from './rate-limit';

/**
 * Broadcast campaigns: a composed message fanned out to a restaurant's VIP list
 * (functional spec §4).
 *
 * Every function here takes `restaurantId` first and scopes its own lookups by
 * it. That is the whole of the tenancy story — `/admin` resolves the id from
 * the route and `/dashboard` from the owner's session, and neither can reach
 * another restaurant's campaign no matter what it posts. Keep it that way: a
 * function that takes only a campaign id is one route bug away from a leak.
 *
 * The claim, the run, and how the active-offer index keys on the send rather
 * than the campaign are in decisions.md, "A broadcast is a run, and the run
 * names the claim".
 */

/**
 * A ceiling on one send, well above any plausible independent restaurant's
 * list. It is a runaway guard, not a product limit: hitting it means either the
 * audience query is wrong or somebody is using us for something we did not
 * sell them.
 */
export const MAX_RECIPIENTS_PER_RUN = 20_000;

/**
 * Broadcasts a restaurant may start in a day. Applies to admins too — the
 * Resend quota and the guest's inbox do not care who clicked the button, and
 * one rule is easier to reason about than two.
 */
export const SENDS_PER_DAY = 10;

export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';

/**
 * Campaign statuses a *failed* send may still be re-sent from: an automation
 * ('active'), a broadcast mid-flight, and one that finished. And run statuses,
 * where null means the send never belonged to a run at all.
 *
 * Deliberately an allowlist. `stillSending` in broadcast-drain.ts asks the
 * stricter positive question — is this campaign actively sending right now —
 * so any status nobody thought about stops the drain automatically. A retry
 * has to permit `sent`/`done` (retrying the forty that failed out of two
 * thousand is the whole point of the worklist), so it cannot reuse that check;
 * spelling the permitted set out instead of denying `cancelled` keeps the same
 * fail-closed property, and a new terminal status blocks both paths without
 * anyone remembering this file.
 */
export const RESENDABLE_CAMPAIGN: readonly string[] = ['active', 'sending', 'sent'];
export const RESENDABLE_RUN: readonly string[] = ['running', 'done'];

/** Whether this campaign/run has been stopped, so no further mail may go out. */
export function broadcastStopped(campaignStatus: string, runStatus: string | null): boolean {
  if (!RESENDABLE_CAMPAIGN.includes(campaignStatus)) return true;
  return runStatus !== null && !RESENDABLE_RUN.includes(runStatus);
}

export interface BroadcastInput {
  name: string;
  channels: BroadcastChannels;
  /**
   * The text copy — its own field, not the email body cut down.
   *
   * Carried even when `channels` is 'email', rather than nulled: an owner
   * toggling the picker back and forth to compare would otherwise lose whatever
   * they had typed, and the drain reads it only when the channel is on.
   */
  smsBody: string;
  subject: string;
  body: string;
  /** Set = offer drop, null = announcement. Presence IS the distinction. */
  templateId: string | null;
  /** Broadcast override for the offer's expiry; null falls back to the template. */
  offerEndsAt: Date | null;
}

/**
 * How far a run has got.
 *
 * `sent`, `failed` and `pending` count **recipients**, not messages — distinct
 * customers with at least one row in that state. That is what keeps "480 of
 * 500 sent" arithmetic once a run can write two rows per guest: a naive row
 * count on a 'both' broadcast reaches twice its own denominator, which reads as
 * a bug however carefully the label is worded. A guest whose email went and
 * whose text failed appears in both, which is the honest answer to a question
 * with two answers.
 *
 * `worked` is overlap-free — distinct recipients with any settled row — but
 * it is a floor, not completion: a settled email marks the recipient worked
 * while their text can stay owed for a day behind an exhausted budget.
 * `sent + failed` is worse still — the two overlap on a two-channel run and
 * their sum can exceed the denominator.
 *
 * `remaining` is the honest countdown: recipients still owed something on at
 * least one channel, counted by the drain's own due rule. Filled in for
 * *running* runs everywhere they render — the single-broadcast read and the
 * list — and null on finished ones, whose numbers can never change again.
 *
 * `smsSent` and `smsFailed` are message counts, for the line that says how the
 * text half did. They are absent from an email-only run.
 */
export interface BroadcastProgress {
  sent: number;
  failed: number;
  pending: number;
  worked: number;
  remaining: number | null;
  smsSent: number;
  smsFailed: number;
}

/** What a broadcast sends on. 'sms' is text-only — no email is built at all. */
export type BroadcastChannels = 'email' | 'both' | 'sms';

export const BROADCAST_CHANNELS: BroadcastChannels[] = ['email', 'both', 'sms'];

export interface BroadcastSummary {
  id: string;
  name: string;
  channels: BroadcastChannels;
  /** The text copy. Empty on an email-only broadcast. */
  smsBody: string;
  subject: string;
  body: string;
  status: BroadcastStatus;
  templateId: string | null;
  offerEndsAt: Date | null;
  scheduledFor: Date | null;
  sentAt: Date | null;
  createdAt: Date;
  run: { id: string; status: string; plannedRecipients: number } | null;
  progress: BroadcastProgress;
}

export type StartFailure =
  | 'rate-limited'
  | 'too-many-recipients'
  | 'no-recipients'
  | 'not-startable'
  | 'paused'
  | 'demo'
  | 'past-schedule'
  | 'offer-ended';

export type StartResult = { ok: true; scheduled: boolean } | { ok: false; reason: StartFailure };

/** Statuses a broadcast can still be edited or started from. */
const EDITABLE: BroadcastStatus[] = ['draft', 'scheduled'];

function isEditable(status: string): boolean {
  return EDITABLE.includes(status as BroadcastStatus);
}

/**
 * Everyone a run would mail, as a `where` clause.
 *
 * `before` freezes the audience at the run's start, which is what gives a run a
 * defined terminating set and keeps `plannedRecipients` honest — a guest who
 * signs up mid-drain gets the welcome sequence instead, which is the right
 * message for someone who joined ten minutes ago.
 *
 * `isOfferDrop` is the answer to "may a guest hold several codes at once?", and
 * it lives here rather than in a database constraint on purpose.
 * `offer_customer_active_uq` cannot express it — a partial index predicate must
 * be IMMUTABLE, so it can never know what "expired" means — and even if it
 * could, its only available answer is a hard failure. Here the question can be
 * answered the way it should be: somebody already holding an unredeemed,
 * unexpired offer has a reason to come in already, so a second code is waste;
 * once that offer expires unused they become reachable again.
 *
 * It applies to offer drops only. An announcement issues nothing, so there is
 * nothing to stack and no reason to narrow who hears the news.
 *
 * `exemptRunId` carves out the one case where that rule eats its own tail: an
 * offer a run minted must not exclude its holder from the run that minted it.
 * The drain mints before it claims, so a 429 refund or a crash in between
 * leaves a live offer nobody was told about — and without the exemption the
 * holder drops out of the very audience that would have adopted it, the run
 * closes a recipient short, and the orphan blocks them from offer drops until
 * it expires. See decisions.md, "A 429 refunds the claim".
 *
 * Served by `customer_restaurant_created_idx`, with the anti-join on
 * `offer_customerId_idx`.
 */
export interface AudienceOptions {
  /** Freeze the audience at this instant. Omitted means "as of now".*/
  before?: Date;
  /** Offer drops only: skip anyone already holding a live offer. */
  isOfferDrop?: boolean;
  /** Offers this run minted do not exclude their holder from this run. */
  exemptRunId?: string;
  /**
   * The campaign's `channels`. Defaults to email, which is what every caller
   * meant before broadcasts could text.
   */
  channels?: string;
}

export function audienceWhere(restaurantId: string, opts: AudienceOptions = {}) {
  const { before, isOfferDrop = false, exemptRunId, channels = 'email' } = opts;
  return and(
    eq(customer.restaurantId, restaurantId),
    reachableOn(channels),
    before ? lte(customer.createdAt, before) : undefined,
    isOfferDrop
      ? notExists(
          db
            .select({ one: sql`1` })
            .from(offer)
            .where(
              and(
                eq(offer.customerId, customer.id),
                isNull(offer.redeemedAt),
                // Measured against the freeze, not the clock. With `now()` here
                // an offer expiring mid-drain would quietly add its holder to a
                // run already in progress, so the audience would grow while it
                // sent and `plannedRecipients` would understate it. Anchoring
                // to `before` keeps the whole audience a pure function of the
                // run's start, which is the property the freeze exists for.
                gt(offer.expiresAt, before ?? sql`now()`),
                // `is distinct from`, never `<>`: `run_id` is null on every
                // welcome and VIP-signup offer, and `<>` answers NULL for
                // those rows — which SQL reads as "no match", quietly letting
                // a run mail a guest who is holding a live welcome code.
                exemptRunId ? sql`${offer.runId} is distinct from ${exemptRunId}` : undefined
              )
            )
        )
      : undefined
  );
}

export async function countRecipients(
  restaurantId: string,
  opts: AudienceOptions = {}
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(audienceWhere(restaurantId, opts));
  return Number(row?.n ?? 0);
}

/**
 * Still owed by this run on at least one of its channels: this run sends on
 * it, this guest is reachable on it, and no row for it exists yet.
 *
 * One predicate, two consumers — the drain's `dueRecipients` selects the next
 * batch with it, and `countRemainingRecipients` reports how many are left. A
 * progress display that counted by any other rule would disagree with what the
 * drain actually still intends to send, which is how "100% done" and "texts
 * still going out" end up on the same screen.
 */
export function owedOn(runId: string, channels: string) {
  const owed = (channel: 'email' | 'sms', eligible: SQL | undefined) =>
    and(
      eligible,
      notExists(
        db
          .select({ one: sql`1` })
          .from(message)
          .where(
            and(
              eq(message.runId, runId),
              eq(message.customerId, customer.id),
              eq(message.channel, channel)
            )
          )
      )
    );

  const arms = [
    sendsEmail(channels) ? owed('email', emailEligible()) : undefined,
    sendsSms(channels) ? owed('sms', smsEligible()) : undefined
  ].filter(Boolean);
  return arms.length > 1 ? or(...arms) : arms[0];
}

/**
 * How many of a running broadcast's recipients are still owed something —
 * the honest numerator for "how far along is this run".
 *
 * `worked` in the progress counts cannot answer this: a settled email marks
 * the recipient worked while their text can stay owed for a day behind an
 * exhausted budget, so a both-channel run would read 100% with its texts
 * still due. Counted by the drain's own rule instead, and only for the one
 * run a page is actually watching — the list view keeps the cheap grouped
 * counts.
 */
export async function countRemainingRecipients(
  restaurantId: string,
  run: { id: string; startedAt: Date },
  isOfferDrop: boolean,
  channels: string
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(
      and(
        audienceWhere(restaurantId, {
          before: run.startedAt,
          isOfferDrop,
          exemptRunId: run.id,
          channels
        }),
        owedOn(run.id, channels)
      )
    );
  return Number(row?.n ?? 0);
}

/**
 * The counting rule, in one place: recipients by state, messages by channel.
 * Written once and used by both the single-run read and the list's grouped one,
 * so a page cannot show a different number from the one beside it.
 */
const PROGRESS_COLUMNS = {
  sent: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'sent')`,
  failed: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'failed')`,
  pending: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'pending')`,
  // The per-status counts above overlap on a two-channel run — a guest whose
  // email sent and whose text failed is in both `sent` and `failed` — so
  // nothing arithmetic may be done across them. `worked` is the overlap-free
  // count for "how far along is this run": distinct guests with any settled
  // row, which can never exceed the planned denominator.
  worked: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} <> 'pending')`,
  smsSent: sql<number>`count(*) filter (where ${message.channel} = 'sms' and ${message.status} = 'sent')`,
  smsFailed: sql<number>`count(*) filter (where ${message.channel} = 'sms' and ${message.status} = 'failed')`
} as const;

const NO_PROGRESS: BroadcastProgress = {
  sent: 0,
  failed: 0,
  pending: 0,
  worked: 0,
  remaining: null,
  smsSent: 0,
  smsFailed: 0
};

function toProgress(
  row: Record<Exclude<keyof BroadcastProgress, 'remaining'>, unknown> | undefined
): BroadcastProgress {
  if (!row) return NO_PROGRESS;
  return {
    sent: Number(row.sent ?? 0),
    failed: Number(row.failed ?? 0),
    pending: Number(row.pending ?? 0),
    worked: Number(row.worked ?? 0),
    remaining: null,
    smsSent: Number(row.smsSent ?? 0),
    smsFailed: Number(row.smsFailed ?? 0)
  };
}

/** Progress counted from the ledger, so it cannot disagree with what was sent. */
async function progressFor(runId: string | null): Promise<BroadcastProgress> {
  if (!runId) return NO_PROGRESS;
  const [row] = await db.select(PROGRESS_COLUMNS).from(message).where(eq(message.runId, runId));
  return toProgress(row);
}

/** The most recent run for a campaign, live or finished. */
async function latestRun(campaignId: string) {
  const [row] = await db
    .select()
    .from(campaignRun)
    .where(eq(campaignRun.campaignId, campaignId))
    .orderBy(desc(campaignRun.startedAt))
    .limit(1);
  return row;
}

/**
 * Broadcasts only — the welcome campaign is a system row and never listed.
 *
 * Three queries regardless of how many broadcasts there are. Doing this per row
 * would be 1 + 2N round trips to Neon, and a restaurant with twenty broadcasts
 * would pay forty of them to draw one table.
 */
export async function listBroadcasts(restaurantId: string): Promise<BroadcastSummary[]> {
  const rows = await db
    .select({ c: campaign })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'broadcast')))
    .orderBy(desc(campaign.createdAt));
  if (rows.length === 0) return [];

  const campaignIds = rows.map((r) => r.c.id);

  // The newest run per campaign, picked in SQL rather than by sorting in JS.
  const runs = await db
    .selectDistinctOn([campaignRun.campaignId])
    .from(campaignRun)
    .where(inArray(campaignRun.campaignId, campaignIds))
    .orderBy(campaignRun.campaignId, desc(campaignRun.startedAt));
  const runByCampaign = new Map(runs.map((r) => [r.campaignId, r]));

  const runIds = runs.map((r) => r.id);
  const counts = runIds.length
    ? await db
        .select({ runId: message.runId, ...PROGRESS_COLUMNS })
        .from(message)
        .where(inArray(message.runId, runIds))
        .groupBy(message.runId)
    : [];
  const progressByRun = new Map(counts.map((c) => [c.runId, toProgress(c)]));

  // The countdown, for the runs that are actually moving. Finished runs stay
  // on the cheap grouped counts — their numbers can never change again — but
  // a *running* run rendered from `worked` alone reads 100% with its texts
  // still owed, and the list would disagree with the editor page beside it.
  // Bounded cost: `campaign_run_live_uq` allows one live run per campaign and
  // sends are capped per day, so this is a handful of counts at most, paid
  // only while something is sending.
  for (const { c } of rows) {
    const run = runByCampaign.get(c.id);
    if (run?.status !== 'running') continue;
    const progress = progressByRun.get(run.id) ?? { ...NO_PROGRESS };
    progress.remaining = await countRemainingRecipients(
      restaurantId,
      { id: run.id, startedAt: run.startedAt },
      Boolean(c.templateId),
      c.channels
    );
    progressByRun.set(run.id, progress);
  }

  return rows.map(({ c }) => {
    const run = runByCampaign.get(c.id);
    return shape(c, run, progressByRun.get(run?.id ?? '') ?? NO_PROGRESS);
  });
}

export async function getBroadcast(
  restaurantId: string,
  campaignId: string
): Promise<BroadcastSummary | undefined> {
  const [row] = await db
    .select({ c: campaign })
    .from(campaign)
    // Scoped by restaurant as well as id: a crafted post naming somebody else's
    // campaign finds nothing rather than editing it.
    .where(
      and(
        eq(campaign.id, campaignId),
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'broadcast')
      )
    )
    .limit(1);
  if (!row) return undefined;
  const run = await latestRun(row.c.id);
  const progress = await progressFor(run?.id ?? null);
  // The countdown, filled in only for the run somebody is actually watching:
  // `worked` cannot say when a both-channel run is done, because a settled
  // email marks a recipient worked while their text stays owed.
  if (run?.status === 'running') {
    progress.remaining = await countRemainingRecipients(
      restaurantId,
      { id: run.id, startedAt: run.startedAt },
      Boolean(row.c.templateId),
      row.c.channels
    );
  }
  return shape(row.c, run, progress);
}

function shape(
  c: typeof campaign.$inferSelect,
  run: typeof campaignRun.$inferSelect | undefined,
  progress: BroadcastProgress
): BroadcastSummary {
  return {
    id: c.id,
    name: c.name,
    channels: c.channels as BroadcastChannels,
    smsBody: c.smsBody ?? '',
    subject: c.subject ?? '',
    body: c.body ?? '',
    status: c.status as BroadcastStatus,
    templateId: c.templateId,
    offerEndsAt: c.offerEndsAt,
    scheduledFor: c.scheduledFor,
    sentAt: c.sentAt,
    createdAt: c.createdAt,
    run: run ? { id: run.id, status: run.status, plannedRecipients: run.plannedRecipients } : null,
    progress
  };
}

/** The restaurant's offer templates, for the compose form's picker. */
export async function listTemplates(restaurantId: string) {
  return db
    .select({
      id: offerTemplate.id,
      name: offerTemplate.name,
      description: offerTemplate.description,
      expiryDays: offerTemplate.expiryDays
    })
    .from(offerTemplate)
    .where(eq(offerTemplate.restaurantId, restaurantId))
    .orderBy(offerTemplate.name);
}

/** Creates a template. The welcome one is managed by `ensureWelcomeCampaign`. */
export async function createTemplate(
  restaurantId: string,
  values: { name: string; description: string; expiryDays: number | null }
): Promise<string> {
  const [row] = await db
    .insert(offerTemplate)
    .values({ restaurantId, ...values })
    .returning({ id: offerTemplate.id });
  return row.id;
}

/**
 * Deletes a template nothing has used. The RESTRICT foreign key from `campaign`
 * does the real enforcing — this just turns the constraint violation into a
 * false instead of a 500, since "it is in use" is an ordinary answer here.
 */
export async function deleteTemplate(restaurantId: string, templateId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(offerTemplate)
      .where(and(eq(offerTemplate.id, templateId), eq(offerTemplate.restaurantId, restaurantId)))
      .returning({ id: offerTemplate.id });
    return deleted.length > 0;
  } catch {
    return false;
  }
}

export type SaveFailure = 'not-editable' | 'offer-ends-before-send';

export type SaveResult = { ok: true; id: string } | { ok: false; reason: SaveFailure };

/** Creates a draft, or updates a draft or a not-yet-sent schedule. */
export async function saveBroadcast(
  restaurantId: string,
  input: BroadcastInput,
  campaignId?: string
): Promise<SaveResult> {
  // A template must belong to this restaurant — it arrives from a form.
  if (input.templateId) {
    const [owned] = await db
      .select({ id: offerTemplate.id })
      .from(offerTemplate)
      .where(
        and(eq(offerTemplate.id, input.templateId), eq(offerTemplate.restaurantId, restaurantId))
      )
      .limit(1);
    if (!owned) return { ok: false, reason: 'not-editable' };
  }

  if (campaignId) {
    const existing = await getBroadcast(restaurantId, campaignId);
    // Editing a send that has already gone out would rewrite history: the
    // ledger says what was sent, and the campaign row is where that text lives.
    if (!existing || !isEditable(existing.status)) return { ok: false, reason: 'not-editable' };
    // A scheduled campaign stays editable, which makes this the second writer
    // able to break "the offer outlives the send" — `startBroadcast` is the
    // other, and it re-checks on every (re)schedule. Guarding both writers is
    // what lets `promoteScheduled` promote on time alone, with no re-check.
    if (
      existing.scheduledFor &&
      input.templateId &&
      input.offerEndsAt &&
      input.offerEndsAt <= existing.scheduledFor
    ) {
      return { ok: false, reason: 'offer-ends-before-send' };
    }
    await db
      .update(campaign)
      .set({
        name: input.name,
        channels: input.channels,
        smsBody: input.smsBody,
        subject: input.subject,
        body: input.body,
        templateId: input.templateId,
        offerEndsAt: input.offerEndsAt
      })
      .where(and(eq(campaign.id, campaignId), eq(campaign.restaurantId, restaurantId)));
    return { ok: true, id: campaignId };
  }

  const [created] = await db
    .insert(campaign)
    .values({
      restaurantId,
      type: 'broadcast',
      status: 'draft',
      name: input.name,
      subject: input.subject,
      body: input.body,
      templateId: input.templateId,
      offerEndsAt: input.offerEndsAt,
      channels: input.channels,
      // Pinned rather than left to the column default, which is 'both'.
      // The sequence stages hang off whichever campaign issued the offer, and
      // a broadcast's offer drop is one of them — but no switch anywhere
      // reaches this row: "Reminder & review texts" lives on the welcome
      // offer's page and `toggleSequenceText` refuses every other type. A
      // 'both' here would text the follow-ups of a broadcast the owner
      // composed as email-only, with nothing on screen to turn it off.
      sequenceChannels: 'email',
      smsBody: input.smsBody
    })
    .returning({ id: campaign.id });
  return { ok: true, id: created.id };
}

/** Drafts only. Once a broadcast has a run, its history stops being disposable. */
export async function deleteBroadcast(restaurantId: string, campaignId: string): Promise<boolean> {
  const deleted = await db
    .delete(campaign)
    .where(
      and(
        eq(campaign.id, campaignId),
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'draft')
      )
    )
    .returning({ id: campaign.id });
  return deleted.length > 0;
}

/**
 * Creates the live run for a campaign, or returns the one already there.
 *
 * Idempotent by `campaign_run_live_uq`, which is what stops two concurrent cron
 * ticks starting the same broadcast twice.
 */
export async function ensureRun(campaignId: string, plannedRecipients: number): Promise<string> {
  // Two passes, because losing the insert race does not guarantee a live run is
  // still there to find: the winner's run can finish between our failed insert
  // and our lookup — an audience of one completes almost instantly — and a
  // single-pass version would then dereference nothing. On the second pass the
  // slot is free again and the insert simply wins.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const [created] = await db
      .insert(campaignRun)
      .values({ campaignId, status: 'running', plannedRecipients })
      .onConflictDoNothing({ target: [campaignRun.campaignId], where: sql`status = 'running'` })
      .returning({ id: campaignRun.id });
    if (created) return created.id;

    const [live] = await db
      .select({ id: campaignRun.id })
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.status, 'running')))
      .limit(1);
    if (live) return live.id;
  }
  // Both passes lost the insert and found nothing: something is churning runs
  // for this campaign faster than we can observe, which is worth a real error
  // rather than a confusing property access on undefined.
  throw new Error(`ensureRun: no live run for campaign ${campaignId} after two attempts`);
}

/**
 * Today's run for an automation on a daily cadence — creating it, or picking
 * up one this day already started and did not finish.
 *
 * Returns null only when the day is **done**. That distinction is the whole
 * function. Returning null for any existing run would mean a tick cut off
 * mid-send (edge timeout, deploy, a provider rate limit) abandoned every guest
 * it had not reached yet: the run row would sit `running` under today's key,
 * every later tick would be refused, and those guests would get nothing until
 * their next birthday. Resuming is safe because the per-guest claim on
 * `(run_id, customer_id, channel)` is what actually prevents a duplicate — the
 * run only decides *which day* is in progress.
 *
 * Still not an option on `ensureRun`. That one is get-or-create for a live run
 * and knows nothing about days; this one refuses a day that is already
 * complete, which `ensureRun` would happily restart.
 *
 * `campaign_run_key_uq` is the arbiter, so two concurrent ticks cannot both
 * create today — and if they both *resume* it, the message claim settles it.
 *
 * The stale-run sweep matters: a previous day's run left `running` would
 * otherwise collide with `campaign_run_live_uq` — a different index, which
 * `onConflictDoNothing` would not swallow — and wedge this campaign forever.
 */
export async function claimDailyRun(
  campaignId: string,
  runKey: string,
  plannedRecipients: () => Promise<number>
): Promise<string | null> {
  const today = () =>
    db
      .select({ id: campaignRun.id, status: campaignRun.status })
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.runKey, runKey)))
      .limit(1);

  // Looked up before anything else because it is the common case by a wide
  // margin: a restaurant's day is created once and then found already there on
  // every remaining tick until midnight. Answering from one indexed read keeps
  // those ticks cheap, and `plannedRecipients` — a count over the audience —
  // is never paid for a run this call is only going to decline.
  const [already] = await today();
  if (already) return already.status === 'running' ? already.id : null;

  // A previous day left running would collide on `campaign_run_live_uq`, a
  // different index from the one the insert below infers, so it would throw
  // rather than defer and wedge this campaign permanently.
  await db
    .update(campaignRun)
    .set({ status: 'done', finishedAt: new Date() })
    .where(
      and(
        eq(campaignRun.campaignId, campaignId),
        eq(campaignRun.status, 'running'),
        ne(campaignRun.runKey, runKey)
      )
    );

  const [created] = await db
    .insert(campaignRun)
    .values({ campaignId, status: 'running', plannedRecipients: await plannedRecipients(), runKey })
    .onConflictDoNothing({
      target: [campaignRun.campaignId, campaignRun.runKey],
      where: sql`run_key is not null`
    })
    .returning({ id: campaignRun.id });
  if (created) return created.id;

  // Another tick created today between the lookup and the insert. Same answer
  // as above: continue it if it is unfinished, otherwise the day is closed.
  const [winner] = await today();
  return winner?.status === 'running' ? winner.id : null;
}

/**
 * Starts a broadcast, now or at a time. Does **not** send: it flips the state
 * and lets the drain pick it up on its next minute.
 *
 * Draining inline would put a paced, minutes-long loop inside somebody's form
 * POST — burning that request's subrequest budget, risking a browser timeout,
 * and putting the fan-out in two places.
 */
export async function startBroadcast(args: {
  restaurantId: string;
  campaignId: string;
  scheduledFor?: Date | null;
}): Promise<StartResult> {
  const { restaurantId, campaignId, scheduledFor } = args;

  const existing = await getBroadcast(restaurantId, campaignId);
  // A broadcast sends once. The database no longer forces this — the active
  // offer index keys on the run, so a second run would be legal, which is what
  // makes yearly automations possible. Keeping broadcasts one-shot is a product
  // choice: a re-send with different copy is a different message, and giving it
  // its own campaign keeps "sent to 500, 100 redeemed" true forever instead of
  // blurring several runs together.
  if (!existing || !isEditable(existing.status)) return { ok: false, reason: 'not-startable' };

  const [rest] = await db
    .select({ pausedAt: restaurant.pausedAt, isDemo: restaurant.isDemo })
    .from(restaurant)
    .where(eq(restaurant.id, restaurantId))
    .limit(1);
  if (!rest || isPaused(rest)) return { ok: false, reason: 'paused' };
  // Refused here as well as filtered in the drain, so the UI says why rather
  // than accepting a send that would then quietly never go out.
  if (rest.isDemo) return { ok: false, reason: 'demo' };

  // Checked here rather than only in the form parser, because this is the
  // function that decides what a schedule means. A past time would otherwise be
  // promoted to `sending` by the very next tick, turning "Schedule" into "Send
  // now" without saying so.
  if (scheduledFor && scheduledFor <= new Date()) return { ok: false, reason: 'past-schedule' };

  // A fixed end date was validated as future when the draft was *saved*, which
  // may be weeks ago — and nothing else compares it to the send time. Without
  // this, a stale draft (or a schedule beyond the end date) mails every guest
  // an offer that is expired on arrival.
  const sendsAt = scheduledFor ?? new Date();
  if (existing.templateId && existing.offerEndsAt && existing.offerEndsAt <= sendsAt) {
    return { ok: false, reason: 'offer-ended' };
  }

  const recipients = await countRecipients(restaurantId, {
    isOfferDrop: Boolean(existing.templateId),
    channels: existing.channels
  });
  if (recipients === 0) return { ok: false, reason: 'no-recipients' };
  if (recipients > MAX_RECIPIENTS_PER_RUN) return { ok: false, reason: 'too-many-recipients' };

  // Compare-and-set *first*, so only one of two concurrent submits proceeds.
  // The rate limit is consumed after, and only by the winner: consuming it
  // before this would let a double-click spend two of the day's three sends on
  // one broadcast, one of which never started.
  const target = scheduledFor
    ? { status: 'scheduled' as const, scheduledFor }
    : { status: 'sending' as const, scheduledFor: null };

  const started = await db
    .update(campaign)
    .set(target)
    .where(
      and(
        eq(campaign.id, campaignId),
        eq(campaign.restaurantId, restaurantId),
        // Only from a state that can still be started. Re-read as part of the
        // update rather than trusting the `existing` snapshot above, which is
        // several queries old by now.
        inArray(campaign.status, EDITABLE)
      )
    )
    .returning({ id: campaign.id, previous: campaign.status });
  if (started.length === 0) return { ok: false, reason: 'not-startable' };

  const withinLimit = await consumeRateLimit(
    `broadcast:${restaurantId}:send`,
    SENDS_PER_DAY,
    86_400
  );
  if (!withinLimit) {
    // Compensating write — neon-http has no interactive transactions, so the
    // CAS above cannot be rolled back for free. Back to draft, which is where a
    // never-started broadcast belongs.
    await db
      .update(campaign)
      .set({ status: 'draft', scheduledFor: null })
      .where(and(eq(campaign.id, campaignId), eq(campaign.restaurantId, restaurantId)));
    return { ok: false, reason: 'rate-limited' };
  }

  if (scheduledFor) return { ok: true, scheduled: true };

  await ensureRun(campaignId, recipients);
  return { ok: true, scheduled: false };
}

/**
 * Stops a broadcast. Recipients already mailed stay mailed — this only prevents
 * further sends, which is the most anyone can offer once mail is moving.
 *
 * It also retires the stopped run's undelivered offers, because a cancelled
 * run has no next tick to recover them and a cancelled campaign is not
 * retryable — a code that has not reached its guest by now never will, and a
 * live offer excludes its holder from every future offer drop until it
 * expires. Two remedies, decided by the ledger:
 *
 * - **No message row at all** (a crash between mint and claim, a 429 refund
 *   the run never retried — the state `exemptRunId` would have let the next
 *   tick adopt): the offer is **deleted**. Never communicated, so it is not
 *   history. This is also why the guard is load-bearing — `message.offer_id`
 *   cascades, so deleting a cited offer would take its ledger row with it.
 * - **Cited only by `failed` rows that never reached the inbox** (the address
 *   bounced, and the cancel closed the retry door for good): the offer is
 *   **expired**, not deleted. The failed row is the record and must keep
 *   citing a real offer; expiry frees the guest just the same. "Never
 *   reached" is checked, not assumed: the Resend webhook flips a delivered
 *   send to `failed` on a complaint, so delivery, a click, or a complaint on
 *   the row all mean the guest has the code and the offer stays.
 *
 * Anything else — a `sent` row, or a `pending` send possibly landing this
 * second — leaves the offer untouched. And because those spared rows can keep
 * moving after this snapshot — a `pending` settling `failed`, a `sent` row
 * flipped by a late bounce webhook — the drain re-runs the same retirement on
 * recently cancelled runs (`retireUndeliveredOffers` is idempotent, and the
 * tick is the reconciler). See decisions.md, "Cancelling a run retires its
 * undelivered offers".
 */
export async function cancelBroadcast(restaurantId: string, campaignId: string): Promise<boolean> {
  const updated = await db
    .update(campaign)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(campaign.id, campaignId),
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'broadcast'),
        ne(campaign.status, 'sent')
      )
    )
    .returning({ id: campaign.id });
  if (updated.length === 0) return false;

  await db
    .update(campaignRun)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.status, 'running')));

  // Every run this campaign has, selected fresh — deliberately NOT the rows
  // the update above won. A concurrent drain can close the run `done` between
  // the campaign flip and that update: its own flip to `sent` then loses to
  // our `cancelled`, so the campaign IS cancelled, but the update here matched
  // nothing — and keying the sweep on its returning() would skip exactly the
  // failed recipients this exists to free. The campaign's status is the
  // policy; which statement won the run is an implementation detail. A
  // broadcast is one-shot, so this is one run in practice.
  const runs = await db
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .where(eq(campaignRun.campaignId, campaignId));
  for (const run of runs) await retireUndeliveredOffers(run.id);
  return true;
}

/**
 * Retires a cancelled run's undelivered offers: deletes the uncited, expires
 * the cited-but-never-received. The rules and their reasons are on
 * `cancelBroadcast`, which owns the policy; this is the mechanism, separated
 * so the drain can run it again.
 *
 * Idempotent on purpose. The cancel's own call is a snapshot, and the rows it
 * spares keep moving: a `pending` send it left alone settles `failed` seconds
 * or minutes later (its own drain, or the stale-claim sweep), a 429 refund
 * deletes a claim after the snapshot ran, and a bounce webhook can flip a
 * `sent` row hours after the mail went out. Each of those recreates exactly
 * the stranded state this exists to clear, so the drain re-runs it on runs
 * cancelled within `RETIRE_CANCELLED_HOURS`.
 */
export async function retireUndeliveredOffers(
  runId: string
): Promise<{ deleted: number; expired: number }> {
  const deleted = await db
    .delete(offer)
    .where(
      and(
        eq(offer.runId, runId),
        isNull(offer.redeemedAt),
        notExists(db.select({ one: sql`1` }).from(message).where(eq(message.offerId, offer.id)))
      )
    )
    .returning({ id: offer.id });

  // After the delete, every unredeemed offer left on the run is cited, so
  // the anti-join reads: no citing row says the guest got it, and none
  // shows evidence the mail reached the inbox. `failed` alone is not that
  // evidence — the Resend webhook flips a delivered-then-complained send to
  // `failed` while keeping `deliveredAt`, because the mailbox's verdict is
  // the later, truer fact — and expiring a code that is sitting in the
  // guest's inbox would break a promise they can see. Neither is `skipped`:
  // it settles a claim whose send never happened at all — an unusable
  // number, a 21610 opt-out, SMS unconfigured — so a guest whose only
  // citing row is `skipped` never received their code, and sparing the
  // offer on its account would strand them holding a live offer that
  // blocks every future offer drop. Delivery, a click on the offer link,
  // or a complaint (which presupposes receipt, should the delivered event
  // have been lost) all protect the offer; a bounce leaves `deliveredAt`
  // null and frees the guest, which is the point. The `gt` guard keeps
  // this from re-dating an offer that had already expired on its own —
  // when it lapsed is a fact worth not rewriting, and it is also what
  // makes the re-run cheap: an offer expired by an earlier pass no longer
  // matches.
  const now = new Date();
  const expired = await db
    .update(offer)
    .set({ expiresAt: now })
    .where(
      and(
        eq(offer.runId, runId),
        isNull(offer.redeemedAt),
        gt(offer.expiresAt, now),
        notExists(
          db
            .select({ one: sql`1` })
            .from(message)
            .where(
              and(
                eq(message.offerId, offer.id),
                or(
                  notInArray(message.status, ['failed', 'skipped']),
                  isNotNull(message.deliveredAt),
                  isNotNull(message.clickedAt),
                  like(message.error, 'email.complained%')
                )
              )
            )
        )
      )
    )
    .returning({ id: offer.id });

  return { deleted: deleted.length, expired: expired.length };
}

/**
 * Retires the offers a *completed* run minted but never delivered — the ones
 * cited solely by `skipped` rows.
 *
 * The narrow sibling of `retireUndeliveredOffers`, and the narrowness is the
 * point. A skipped text is the one settlement that is both terminal and
 * undelivered by construction: an unusable number, a cached STOP, a 21610 —
 * none of them ever reach the guest, none of them appear on the admin retry
 * worklist, and the skipped row is precisely what let the run close without
 * delivering. Left alone, that guest holds a live offer they were never told
 * about, and the live-offer anti-join blocks them from every future offer
 * drop until it lapses.
 *
 * `failed` rows are deliberately NOT in scope here, though the cancel path
 * expires them: on a completed run a failed send stays retryable from the
 * admin worklist (§12), and expiring its offer would grey the one button that
 * can still deliver it. A run being *cancelled* is what withdraws that
 * promise; completion is not.
 *
 * Called by the fan-out engine when it wins the close, so it runs exactly once
 * per run, for every caller of the engine — a broadcast and a birthday strand
 * guests identically.
 */
export async function retireSkippedOnlyOffers(runId: string): Promise<number> {
  const now = new Date();
  const expired = await db
    .update(offer)
    .set({ expiresAt: now })
    .where(
      and(
        eq(offer.runId, runId),
        isNull(offer.redeemedAt),
        gt(offer.expiresAt, now),
        // At least one skipped citation — an uncited orphan is the cancel
        // path's business, not completion's...
        sql`exists (select 1 from ${message} where ${message.offerId} = ${offer.id} and ${message.status} = 'skipped')`,
        // ...and nothing but skipped citations: a sent row is delivery, a
        // pending row may become it, and a failed row is still retryable.
        notExists(
          db
            .select({ one: sql`1` })
            .from(message)
            .where(and(eq(message.offerId, offer.id), ne(message.status, 'skipped')))
        )
      )
    )
    .returning({ id: offer.id });
  return expired.length;
}

/**
 * How long after a cancel the drain keeps re-retiring the run's offers.
 *
 * Sized against the slowest late transition: an in-flight `pending` settles
 * within seconds, the stale-claim sweep fails an abandoned one inside
 * `STALE_PENDING_MINUTES`, and a bounce webhook lands within minutes — with
 * Svix retrying delivery for hours if the endpoint is down. A day covers all
 * of them with a wide margin at the cost of a couple of no-op statements per
 * tick, and whatever slips past the window still has the original backstop:
 * the offer expires on its own schedule.
 */
export const RETIRE_CANCELLED_HOURS = 24;

/**
 * The drain's reconcile pass: re-retires the runs of recently cancelled
 * broadcasts, and returns how many offers it retired.
 *
 * Keyed on the **campaign** being cancelled, never on the run's own status,
 * because the run's status is whichever statement happened to win. Two shapes
 * only the campaign can reveal:
 *
 * - a **`done` run under a cancelled campaign** — a drain won its close
 *   between `cancelBroadcast`'s two updates, and the campaign flip to `sent`
 *   then correctly lost to `cancelled`;
 * - a **`running` run under a cancelled campaign** — the cancel crashed
 *   between its two updates. No drain will ever touch it again
 *   (`campaignsNeedingDrain` wants `sending`), so this pass completes the
 *   crashed cancel first and then retires, mirroring the crashed-flip repair.
 *
 * The freshness window is on `finishedAt`, so a stuck `running` run — which
 * has none — is selected regardless of age: it is broken until repaired, and
 * repairing it gives it a `finishedAt` that starts its window.
 */
export async function retireCancelledRuns(now: Date, limit: number): Promise<number> {
  const cutoff = new Date(now.getTime() - RETIRE_CANCELLED_HOURS * 3_600_000);
  const runs = await db
    .select({ id: campaignRun.id, status: campaignRun.status })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'cancelled'),
        or(gt(campaignRun.finishedAt, cutoff), eq(campaignRun.status, 'running'))
      )
    )
    // Newest first, and DESC puts the NULL `finishedAt` of a stuck running
    // run ahead of everything — the most broken state gets the first slot.
    // A cancelled run starts at the top and gets its densest coverage in the
    // minutes after the cancel, which is when the late transitions actually
    // happen; one pushed past `limit` by a fresher cancel has already had
    // hundreds of passes.
    .orderBy(desc(campaignRun.finishedAt))
    .limit(limit);

  let retired = 0;
  for (const run of runs) {
    if (run.status === 'running') {
      await db
        .update(campaignRun)
        .set({ status: 'cancelled', finishedAt: new Date() })
        .where(and(eq(campaignRun.id, run.id), eq(campaignRun.status, 'running')));
      console.warn(`broadcast: completed a crashed cancel for run ${run.id}`);
    }
    const counts = await retireUndeliveredOffers(run.id);
    retired += counts.deleted + counts.expired;
  }
  return retired;
}

/**
 * The composed message as a guest would receive it, built by the same function
 * that sends it — so a preview can never drift from the real thing. Sample
 * values stand in for the per-recipient parts.
 */
async function buildSample(restaurantId: string, found: BroadcastSummary, origin: string) {
  const [rest] = await db.select().from(restaurant).where(eq(restaurant.id, restaurantId)).limit(1);
  if (!rest) return null;

  const template = found.templateId
    ? (await listTemplates(restaurantId)).find((t) => t.id === found.templateId)
    : undefined;

  return broadcastEmail({
    restaurantName: rest.name,
    firstName: 'there',
    subject: found.subject,
    body: found.body,
    unsubscribeUrl: `${origin}/unsubscribe?token=sample`,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    offer: template
      ? {
          description: template.description,
          code: `${rest.codePrefix}-SAMPLE`,
          url: `${origin}/offer/sample`,
          expiresAt: found.offerEndsAt ?? offerExpiry(template.expiryDays, rest),
          timeZone: rest.timezone
        }
      : undefined
  });
}

/** Rendered HTML for the composer's preview pane. */
export async function previewBroadcast(
  restaurantId: string,
  found: BroadcastSummary,
  origin: string
): Promise<string> {
  const built = await buildSample(restaurantId, found, origin);
  return built?.html ?? '';
}

/**
 * Sends one copy of the composed message to a chosen address, with a made-up
 * code when it is an offer drop.
 *
 * Deliberately not recorded in `message`: it is operational mail, like an owner
 * invite or a sign-in code, and the ledger is the guest delivery history. It is
 * also the last thing between a typo and everybody's inbox, so it ships with
 * the composer rather than after it.
 */
export async function sendTestBroadcast(
  restaurantId: string,
  campaignId: string,
  to: string,
  origin: string
): Promise<boolean> {
  const found = await getBroadcast(restaurantId, campaignId);
  if (!found) return false;
  // The test is the *email*, and a text-only broadcast has none — its subject
  // and body are carried-over drafts, possibly empty, and a test built from
  // them would be "[Test] " about nothing. The editor hides the card for this
  // case; refusing here is what makes a crafted post get the same answer.
  if (!sendsEmail(found.channels)) return false;

  const built = await buildSample(restaurantId, found, origin);
  if (!built) return false;

  const sent = await sendEmail(to, { ...built, subject: `[Test] ${built.subject}` });
  return sent.ok;
}

/** Broadcasts with work outstanding, longest-waiting first. Used only by the drain. */
export async function campaignsNeedingDrain(limit: number) {
  return db
    .select({
      campaignId: campaign.id,
      restaurantId: campaign.restaurantId,
      // Both needed before the run exists: the planned count has to be measured
      // by the same rule the drain will send by, or the denominator is a lie —
      // and since the audience widened to "reachable on either channel", the
      // channels are half of that rule.
      templateId: campaign.templateId,
      channels: campaign.channels,
      runId: campaignRun.id,
      startedAt: campaignRun.startedAt
    })
    .from(campaign)
    .innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
    .leftJoin(
      campaignRun,
      and(eq(campaignRun.campaignId, campaign.id), eq(campaignRun.status, 'running'))
    )
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'sending'),
        // Demo restaurants never send, exactly as in the scheduled sequence and
        // the review refresh. The demo restaurant collects real signups from the
        // marketing site, and blasting those people is the one thing the demo
        // must never do.
        eq(restaurant.isDemo, false),
        // Re-checked here as well as per-run: a restaurant paused mid-drain
        // should stop being selected, not merely stop being sent to.
        isNull(restaurant.pausedAt)
      )
    )
    // NULLS FIRST is load-bearing. A campaign promoted a moment ago has no run
    // yet, and Postgres sorts NULLs last by default — so with two long
    // broadcasts already running it would sort behind them on every tick and
    // never start. Creating its run is the cheap part; do that first.
    .orderBy(sql`${campaignRun.startedAt} asc nulls first`)
    .limit(limit);
}

/**
 * Moves schedules whose time has come to `sending`, and returns how many.
 *
 * One statement, so a second concurrent tick matches nothing — the `where`
 * clause is the lock. A crash between this and `ensureRun` leaves a campaign
 * `sending` with no run, which `campaignsNeedingDrain` finds and the drain
 * repairs on its ordinary path.
 */
export async function promoteScheduled(now: Date): Promise<number> {
  const promoted = await db
    .update(campaign)
    .set({ status: 'sending' })
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'scheduled'),
        isNotNull(campaign.scheduledFor),
        lte(campaign.scheduledFor, now)
      )
    )
    .returning({ id: campaign.id });
  return promoted.length;
}
