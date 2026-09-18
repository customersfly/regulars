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
 * Broadcast campaigns: a composed message fanned out to a restaurant's VIP list.
 *
 * Every function here takes `restaurantId` first and scopes its own lookups by
 * it; a function that takes only a campaign id is one route bug away from a leak.
 * See docs/decisions.md, "A broadcast is a campaign_run".
 */

/** A runaway guard, not a product limit. */
export const MAX_RECIPIENTS_PER_RUN = 20_000;

/** Broadcasts a restaurant may start in a day. Applies to admins too. */
export const SENDS_PER_DAY = 10;

export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';

/**
 * Campaign and run statuses a failed send may still be re-sent from. An
 * allowlist, so a new terminal status blocks retries without anyone remembering
 * this file. A retry must permit `sent`/`done`, so it cannot reuse `stillSending`.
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
  /** The text copy. Carried even on an email-only broadcast so toggling the picker loses nothing. */
  smsBody: string;
  subject: string;
  body: string;
  /** Set = offer drop, null = announcement. Presence IS the distinction. */
  templateId: string | null;
}

/**
 * `sent`, `failed` and `pending` count distinct recipients, not messages, and
 * overlap on a two-channel run. `worked` is overlap-free but only a floor;
 * `remaining` (running runs only, null otherwise) is the true countdown, counted
 * by the drain's own due rule. `smsSent`/`smsFailed` are message counts.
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
 * Everyone a run would mail. `before` freezes the audience at the run's start.
 * Offers a guest already holds are deliberately no part of this: an offer never
 * expires, so skipping on it would exclude anyone ever sent one for good. The
 * message-claim anti-join in the drain's due query is what prevents a double send.
 */
export interface AudienceOptions {
  /** Freeze the audience at this instant. Omitted means "as of now".*/
  before?: Date;
  /** The campaign's `channels`. Defaults to email. */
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
 * Still owed by this run on at least one of its channels. One predicate for both
 * the drain's `dueRecipients` and `countRemainingRecipients`, so progress cannot
 * disagree with what the drain still intends to send.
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
 * Recipients of a running broadcast still owed something. `worked` cannot answer
 * this: a settled email marks the recipient worked while their text stays owed.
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

/** Recipients by state, messages by channel; shared by the single-run read and the list. */
const PROGRESS_COLUMNS = {
  sent: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'sent')`,
  failed: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'failed')`,
  pending: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'pending')`,
  // The per-status counts overlap on a two-channel run; `worked` is the overlap-free one.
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

/** Broadcasts only, in three queries regardless of count: neon-http pays a round trip per statement. */
export async function listBroadcasts(restaurantId: string): Promise<BroadcastSummary[]> {
  const rows = await db
    .select({ c: campaign })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'broadcast')))
    .orderBy(desc(campaign.createdAt));
  if (rows.length === 0) return [];

  const campaignIds = rows.map((r) => r.c.id);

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

  // `remaining` only for running runs: `worked` alone reads 100% with texts still owed.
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
    // Scoped by restaurant as well as id: a crafted post naming another's campaign finds nothing.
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
      // Carried so the campaigns list can order an automation's set without a second query.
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
 * Deletes a library template nothing has used. The RESTRICT foreign keys do the
 * enforcing; this turns the violation into a false. `campaign_id is null` is
 * load-bearing: an automation's offers are retired, never deleted.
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
  // Must be this restaurant's, and a library one: an automation's own offer is not attachable.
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
    // A sent broadcast is the ledger's history; it is not rewritten.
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

/** Creates the live run for a campaign, or returns the one already there. Idempotent by `campaign_run_live_uq`. */
export async function ensureRun(campaignId: string, plannedRecipients: number): Promise<string> {
  // Two passes: the winner's run can finish between our failed insert and our lookup.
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
  throw new Error(`ensureRun: no live run for campaign ${campaignId} after two attempts`);
}

/**
 * Today's run for a daily automation: creates it, or resumes one this day
 * already started and did not finish. Returns null only when the day is done,
 * so a tick cut off mid-send is resumed rather than abandoned; the per-guest
 * message claim is what prevents a duplicate. Not an option on `ensureRun`,
 * which would happily restart a finished day.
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

  // The common case, looked up first so `plannedRecipients` is never paid for a declined run.
  const [already] = await today();
  if (already) return already.status === 'running' ? already.id : null;

  // A previous day left running would collide on `campaign_run_live_uq`, a different
  // index from the one the insert below infers, and throw rather than defer.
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

  // Another tick created today between the lookup and the insert.
  const [winner] = await today();
  return winner?.status === 'running' ? winner.id : null;
}

/** Starts a broadcast, now or at a time. Does not send: the drain picks it up on its next minute. */
export async function startBroadcast(args: {
  restaurantId: string;
  campaignId: string;
  scheduledFor?: Date | null;
}): Promise<StartResult> {
  const { restaurantId, campaignId, scheduledFor } = args;

  const existing = await getBroadcast(restaurantId, campaignId);
  // A broadcast sends once; the database no longer forces this (the active-offer index keys on the run).
  if (!existing || !isEditable(existing.status)) return { ok: false, reason: 'not-startable' };

  const [rest] = await db
    .select({ pausedAt: restaurant.pausedAt, isDemo: restaurant.isDemo })
    .from(restaurant)
    .where(eq(restaurant.id, restaurantId))
    .limit(1);
  if (!rest || isPaused(rest)) return { ok: false, reason: 'paused' };
  // Refused here as well as filtered in the drain, so the UI says why.
  if (rest.isDemo) return { ok: false, reason: 'demo' };

  // A past time would be promoted to `sending` by the next tick, turning "Schedule" into "Send now".
  if (scheduledFor && scheduledFor <= new Date()) return { ok: false, reason: 'past-schedule' };

  const recipients = await countRecipients(restaurantId, { channels: existing.channels });
  if (recipients === 0) return { ok: false, reason: 'no-recipients' };
  if (recipients > MAX_RECIPIENTS_PER_RUN) return { ok: false, reason: 'too-many-recipients' };

  // Compare-and-set first; the rate limit is consumed after, and only by the winner.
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
        // Re-checked in the update rather than trusting the `existing` snapshot.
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
    // Compensating write: neon-http has no transactions, so the CAS above cannot be rolled back.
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

/** Stops a broadcast; recipients already mailed stay mailed. Stranded offers need no cleanup. */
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
 * Completes a cancel that crashed between `cancelBroadcast`'s two updates (no
 * transaction behind them). A run left `running` under a cancelled campaign
 * would block any future run through `campaign_run_live_uq`. Run by the drain
 * every tick; returns how many it completed.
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

/** The composed message built by the same function that sends it, so a preview cannot drift. */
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
    accent: rest.accent,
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

/** Sends one copy to a chosen address. Not recorded in `message`: the ledger is guest delivery history. */
export async function sendTestBroadcast(
  restaurantId: string,
  campaignId: string,
  to: string,
  origin: string
): Promise<boolean> {
  const found = await getBroadcast(restaurantId, campaignId);
  if (!found) return false;
  // The test is the email, and a text-only broadcast has none.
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
        // The planned count must be measured by the same rule the drain sends by.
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
          // The demo collects real signups from the marketing site and must never blast them.
          eq(restaurant.isDemo, false),
          // A restaurant paused mid-drain should stop being selected, not merely stop being sent to.
          isNull(restaurant.pausedAt)
        )
      )
      // NULLS FIRST is load-bearing: a campaign with no run yet would otherwise sort
      // behind long-running broadcasts on every tick and never start.
      .orderBy(sql`${campaignRun.startedAt} asc nulls first`)
      .limit(limit)
  );
}

/** Moves due schedules to `sending`. One statement, so a concurrent tick matches nothing. */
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
