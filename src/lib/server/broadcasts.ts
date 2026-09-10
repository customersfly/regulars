import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
  type SQL
} from 'drizzle-orm';
import { db } from './db';
import { campaign, campaignRun, customer, message, offerTemplate, restaurant } from './db/schema';
import { sendEmail } from './email/resend';
import { broadcastEmail } from './email/templates/broadcast';
import { logoUrl } from './logos';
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
  | 'past-schedule';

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
 * Offers a guest already holds are deliberately no part of this. An offer is a
 * tracked ordering link that never expires, so "already holding a live offer"
 * is not a state a guest can leave — skipping on it would exclude anyone ever
 * sent one, permanently. What keeps a guest from being reached twice by the
 * same run is the message-claim anti-join in the drain's due query, never
 * offer state.
 *
 * Served by `customer_restaurant_created_idx`.
 */
export interface AudienceOptions {
  /** Freeze the audience at this instant. Omitted means "as of now".*/
  before?: Date;
  /**
   * The campaign's `channels`. Defaults to email, which is what every caller
   * meant before broadcasts could text.
   */
  channels?: string;
}

export function audienceWhere(restaurantId: string, opts: AudienceOptions = {}) {
  const { before, channels = 'email' } = opts;
  return and(
    eq(customer.restaurantId, restaurantId),
    reachableOn(channels),
    before ? lte(customer.createdAt, before) : undefined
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
  channels: string
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(
      and(
        audienceWhere(restaurantId, { before: run.startedAt, channels }),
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
      promoCode: offerTemplate.promoCode,
      orderingUrl: offerTemplate.orderingUrl,
      /** Set on an automation's own offers; null on a library one. */
      campaignId: offerTemplate.campaignId,
      // All three meaningful on an automation's offers alone, and carried so the
      // campaigns list can pick out an automation's set in the set's own order —
      // `automationTemplates`' order, `createdAt` tiebreak included — without a
      // second query. A library template is always position 0 and never retired.
      position: offerTemplate.position,
      retiredAt: offerTemplate.retiredAt,
      createdAt: offerTemplate.createdAt
    })
    .from(offerTemplate)
    .where(eq(offerTemplate.restaurantId, restaurantId))
    .orderBy(offerTemplate.name);
}

/** Creates a template. The welcome one is managed by `ensureWelcomeCampaign`. */
export async function createTemplate(
  restaurantId: string,
  values: {
    name: string;
    description: string;
    promoCode: string | null;
    orderingUrl: string | null;
  }
): Promise<string> {
  const [row] = await db
    .insert(offerTemplate)
    .values({ restaurantId, ...values })
    .returning({ id: offerTemplate.id });
  return row.id;
}

/**
 * Deletes a **library** template nothing has used.
 *
 * The RESTRICT foreign keys from `campaign` and `offer_item` do the real
 * enforcing — this just turns the constraint violation into a false instead of
 * a 500, since "it is in use" is an ordinary answer here.
 *
 * `campaign_id is null` is the load-bearing half. An automation's offers used
 * to be protected by `campaign.template_id`'s RESTRICT, and they no longer are
 * — the column points the other way now — so without this a welcome offer the
 * owner had just added, with nothing issued from it yet, could be deleted
 * through the library by a crafted post. Retiring is the only way to withdraw
 * one (`retireAutomationTemplate`).
 */
export async function deleteTemplate(restaurantId: string, templateId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(offerTemplate)
      .where(
        and(
          eq(offerTemplate.id, templateId),
          eq(offerTemplate.restaurantId, restaurantId),
          isNull(offerTemplate.campaignId)
        )
      )
      .returning({ id: offerTemplate.id });
    return deleted.length > 0;
  } catch {
    return false;
  }
}

export type SaveFailure = 'not-editable';

export type SaveResult = { ok: true; id: string } | { ok: false; reason: SaveFailure };

/** Creates a draft, or updates a draft or a not-yet-sent schedule. */
export async function saveBroadcast(
  restaurantId: string,
  input: BroadcastInput,
  campaignId?: string
): Promise<SaveResult> {
  // A template must belong to this restaurant, and must be a library one — it
  // arrives from a form. An automation's own offer is not attachable: a
  // broadcast pointing at it would send the welcome gift under a one-time
  // campaign's name, and its figures would land on the welcome offer's row.
  if (input.templateId) {
    const [owned] = await db
      .select({ id: offerTemplate.id })
      .from(offerTemplate)
      .where(
        and(
          eq(offerTemplate.id, input.templateId),
          eq(offerTemplate.restaurantId, restaurantId),
          isNull(offerTemplate.campaignId)
        )
      )
      .limit(1);
    if (!owned) return { ok: false, reason: 'not-editable' };
  }

  if (campaignId) {
    const existing = await getBroadcast(restaurantId, campaignId);
    // Editing a send that has already gone out would rewrite history: the
    // ledger says what was sent, and the campaign row is where that text lives.
    if (!existing || !isEditable(existing.status)) return { ok: false, reason: 'not-editable' };
    await db
      .update(campaign)
      .set({
        name: input.name,
        channels: input.channels,
        smsBody: input.smsBody,
        subject: input.subject,
        body: input.body,
        templateId: input.templateId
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
      channels: input.channels,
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

  const recipients = await countRecipients(restaurantId, { channels: existing.channels });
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
 * The stopped run's offers are simply left where they are. An offer is a
 * tracked ordering link that never expires and blocks nothing, so an offer the
 * cancel stranded mid-flight — minted but never claimed, or cited only by a
 * failed send — costs the guest nothing and needs no cleanup.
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
  return true;
}

/**
 * Completes a cancel that crashed between `cancelBroadcast`'s two updates.
 *
 * The campaign flip and the run flip are separate statements with no
 * transaction behind them (neon-http has none), so a Worker dying between the
 * two leaves a run `running` forever under a `cancelled` campaign. That state
 * is inert today — the drain only selects `sending` campaigns — but it is a
 * lie every reader inherits: `campaign_run_live_uq` permanently blocks any
 * future run for the campaign, and anything asking "what is in flight?" counts
 * a send that ended weeks ago. The drain runs this every tick, mirroring its
 * crashed-flip repair for the `sent` side of the same gap.
 *
 * Returns how many runs it completed — normally zero, and the warning is what
 * says the crash window was actually hit.
 */
export async function repairCrashedCancels(): Promise<number> {
  const stuck = await db
    .select({ id: campaignRun.id })
    .from(campaignRun)
    .innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
    .where(
      and(
        eq(campaign.type, 'broadcast'),
        eq(campaign.status, 'cancelled'),
        eq(campaignRun.status, 'running')
      )
    );

  for (const run of stuck) {
    await db
      .update(campaignRun)
      .set({ status: 'cancelled', finishedAt: new Date() })
      .where(and(eq(campaignRun.id, run.id), eq(campaignRun.status, 'running')));
    console.warn(`broadcast: completed a crashed cancel for run ${run.id}`);
  }
  return stuck.length;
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
    name: 'there',
    subject: found.subject,
    body: found.body,
    unsubscribeUrl: `${origin}/unsubscribe?token=sample`,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(origin, rest),
    offer: template
      ? {
          description: template.description,
          promoCode: template.promoCode,
          url: `${origin}/go/sample`,
          redemption: rest.redemption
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
  return (
    db
      .select({
        campaignId: campaign.id,
        restaurantId: campaign.restaurantId,
        // Needed before the run exists: the planned count has to be measured by
        // the same rule the drain will send by, or the denominator is a lie —
        // and since the audience widened to "reachable on either channel", the
        // channels are that rule.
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
      .limit(limit)
  );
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
