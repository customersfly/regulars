import { and, count, desc, eq, inArray, isNull, lte, notExists, sql } from 'drizzle-orm';
import { paged, type Paged, type PageRequest } from './admin-lists';
import { db } from './db';
import {
  campaign,
  campaignRun,
  customer,
  message,
  offerItem,
  offerTemplate,
  restaurant
} from './db/schema';
import { sendEmail } from './email/resend';
import { compose } from './messages';
import { isPaused, notSentInRun, owedOn, reachableOn, sendsEmail } from './sending';
import { smsBodyBudget } from './sms/templates';
import { consumeRateLimit, refundRateLimit } from './rate-limit';

/**
 * Broadcast campaigns: a composed message fanned out to a restaurant's VIP list.
 *
 * Every function a route reaches takes `restaurantId` first and scopes its own
 * lookups by it; a function that takes only a campaign id is one route bug away
 * from a leak. `ensureRun` is the exception, called only once a scoped caller
 * (`startBroadcast`, the drain) has found the campaign.
 * See docs/decisions.md, "A broadcast is a campaign_run".
 */

/** A runaway guard, not a product limit. */
const MAX_RECIPIENTS_PER_RUN = 20_000;

/** Broadcasts a restaurant may start in a day. Applies to admins too. */
export const SENDS_PER_DAY = 10;

/** The `[campaignId]` of a broadcast that does not exist yet; its first save redirects to the real id. */
export const NEW = 'new';

/**
 * The septets a text has left. Its offer link and promo code come out of the
 * same 160, and the link's host is longer on a preview than in production.
 */
export const smsBudget = (
  restaurantName: string,
  origin: string,
  offer?: { promoCode: string | null }
) =>
  smsBodyBudget({
    restaurantName,
    origin,
    hasOffer: offer !== undefined,
    promoCode: offer?.promoCode
  });

export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';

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
 * `remaining` (a running run read on its own page, null otherwise) is the true
 * countdown, counted by the drain's own due rule. `smsSent`/`smsFailed` are message counts.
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

interface AudienceOptions {
  /** Freeze the audience at this instant, the run's start. Omitted means "as of now". */
  before?: Date;
  /** The campaign's `channels`. Defaults to email. */
  channels?: string;
}

/**
 * Everyone a run would mail. Offers a guest already holds are deliberately no
 * part of this: an offer never expires, so skipping on it would exclude anyone
 * ever sent one for good. The message-claim anti-join in the drain's due query
 * is what prevents a double send.
 */
function audienceWhere(restaurantId: string, opts: AudienceOptions = {}) {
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
  return row.n;
}

/** A run in progress, as the drain and the progress count read it. */
export interface LiveRun {
  id: string;
  /** Where the audience is frozen. */
  startedAt: Date;
}

/** Everyone a run is for: the audience as it stood when the run started. */
export function runAudience(restaurantId: string, run: LiveRun, channels: string) {
  return audienceWhere(restaurantId, { before: run.startedAt, channels });
}

/**
 * Recipients of a running broadcast still owed something, by the rule the drain
 * sends by. `worked` cannot answer this: a settled email marks the recipient
 * worked while their text stays owed.
 */
async function countRemainingRecipients(
  restaurantId: string,
  run: LiveRun,
  channels: string
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(and(runAudience(restaurantId, run, channels), owedOn(channels, notSentInRun(run.id))));
  return row.n;
}

/** Recipients by state, messages by channel, per run. */
const PROGRESS_COLUMNS = {
  sent: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'sent')::int`,
  failed: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'failed')::int`,
  pending: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} = 'pending')::int`,
  // The per-status counts overlap on a two-channel run; `worked` is the overlap-free one.
  worked: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} <> 'pending')::int`,
  smsSent: sql<number>`count(*) filter (where ${message.channel} = 'sms' and ${message.status} = 'sent')::int`,
  smsFailed: sql<number>`count(*) filter (where ${message.channel} = 'sms' and ${message.status} = 'failed')::int`
} as const;

type RunCounts = Omit<BroadcastProgress, 'remaining'>;

const NO_RUN: RunCounts = { sent: 0, failed: 0, pending: 0, worked: 0, smsSent: 0, smsFailed: 0 };

/** A run's counts, or zeros for a campaign with no run yet. Always a fresh object. */
function toProgress(counts: RunCounts = NO_RUN): BroadcastProgress {
  return { ...counts, remaining: null };
}

/**
 * These campaigns with their latest run and its progress, counted from the
 * ledger so it cannot disagree with what was sent. Two queries however many
 * there are: neon-http pays a round trip per statement. `remaining` adds one
 * per running run, for the composer's progress bar; the list draws none.
 */
async function summarize(
  restaurantId: string,
  campaigns: (typeof campaign.$inferSelect)[],
  opts: { remaining: boolean }
): Promise<BroadcastSummary[]> {
  if (campaigns.length === 0) return [];

  const campaignIds = campaigns.map((c) => c.id);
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
  const countsByRun = new Map(counts.map(({ runId, ...c }) => [runId, c]));

  return Promise.all(
    campaigns.map(async (c) => {
      const run = runByCampaign.get(c.id);
      const progress = toProgress(run && countsByRun.get(run.id));
      // Only for a running run: `worked` alone reads 100% with texts still owed.
      if (opts.remaining && run?.status === 'running') {
        progress.remaining = await countRemainingRecipients(restaurantId, run, c.channels);
      }
      return shape(c, run, progress);
    })
  );
}

/** A page of the restaurant's one-time campaigns, newest first. */
export async function listBroadcasts(
  restaurantId: string,
  req: PageRequest
): Promise<Paged<BroadcastSummary>> {
  const where = and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'broadcast'));
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(campaign)
      .where(where)
      // The id settles a tie, so a row cannot sit on two pages.
      .orderBy(desc(campaign.createdAt), desc(campaign.id))
      .limit(req.perPage)
      .offset(req.offset),
    db.select({ total: count() }).from(campaign).where(where)
  ]);
  return paged(await summarize(restaurantId, rows, { remaining: false }), total, req);
}

export async function getBroadcast(
  restaurantId: string,
  campaignId: string
): Promise<BroadcastSummary | undefined> {
  const rows = await db
    .select()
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
  const [found] = await summarize(restaurantId, rows, { remaining: true });
  return found;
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

/** An unsaved draft, shaped like a saved one so the composer needs no branch. */
export function emptyBroadcast(): BroadcastSummary {
  return {
    id: '',
    name: '',
    channels: 'email',
    smsBody: '',
    subject: '',
    body: '',
    status: 'draft',
    templateId: null,
    scheduledFor: null,
    sentAt: null,
    createdAt: new Date(),
    run: null,
    progress: toProgress()
  };
}

/** A library offer as the composer and the library list show it. */
export interface LibraryOffer {
  id: string;
  name: string;
  description: string;
  promoCode: string | null;
  /** This offer's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
}

/** The restaurant's offer templates, automations' own included; `campaignId` tells them apart. */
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

/** One of the restaurant's library templates. An automation's own offer is not attachable. */
async function libraryTemplate(restaurantId: string, templateId: string) {
  const [row] = await db
    .select({ description: offerTemplate.description, promoCode: offerTemplate.promoCode })
    .from(offerTemplate)
    .where(
      and(
        eq(offerTemplate.id, templateId),
        eq(offerTemplate.restaurantId, restaurantId),
        isNull(offerTemplate.campaignId)
      )
    )
    .limit(1);
  return row;
}

/** Creates a template. An automation's own are managed in `automations.ts`. */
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
 * Deletes a library template nothing has used: no broadcast built on it, no
 * gift issued from it (the RESTRICT foreign keys would refuse either). `campaign_id
 * is null` is load-bearing: an automation's offers are retired, never deleted.
 */
export async function deleteTemplate(restaurantId: string, templateId: string): Promise<boolean> {
  const one = { one: sql`1` };
  const deleted = await db
    .delete(offerTemplate)
    .where(
      and(
        eq(offerTemplate.id, templateId),
        eq(offerTemplate.restaurantId, restaurantId),
        isNull(offerTemplate.campaignId),
        notExists(db.select(one).from(campaign).where(eq(campaign.templateId, templateId))),
        notExists(db.select(one).from(offerItem).where(eq(offerItem.templateId, templateId)))
      )
    )
    .returning({ id: offerTemplate.id });
  return deleted.length > 0;
}

export type SaveFailure = 'not-editable';

export type SaveResult = { ok: true; id: string } | { ok: false; reason: SaveFailure };

/** Creates a draft, or updates a draft or a not-yet-sent schedule. */
export async function saveBroadcast(
  restaurantId: string,
  input: BroadcastInput,
  campaignId?: string
): Promise<SaveResult> {
  if (input.templateId && !(await libraryTemplate(restaurantId, input.templateId))) {
    return { ok: false, reason: 'not-editable' };
  }

  if (campaignId) {
    // A sent broadcast is the ledger's history; it is not rewritten. Checked in
    // the update itself, so a save cannot land on a campaign the drain promoted
    // to `sending` after the page was read.
    const saved = await db
      .update(campaign)
      .set({
        name: input.name,
        channels: input.channels,
        smsBody: input.smsBody,
        subject: input.subject,
        body: input.body,
        templateId: input.templateId
      })
      .where(
        and(
          eq(campaign.id, campaignId),
          eq(campaign.restaurantId, restaurantId),
          eq(campaign.type, 'broadcast'),
          inArray(campaign.status, EDITABLE)
        )
      )
      .returning({ id: campaign.id });
    return saved.length > 0 ? { ok: true, id: campaignId } : { ok: false, reason: 'not-editable' };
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
export async function ensureRun(campaignId: string, plannedRecipients: number): Promise<LiveRun> {
  const columns = { id: campaignRun.id, startedAt: campaignRun.startedAt };
  // Two passes: the winner's run can finish between our failed insert and our lookup.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const [created] = await db
      .insert(campaignRun)
      .values({ campaignId, status: 'running', plannedRecipients })
      .onConflictDoNothing({ target: [campaignRun.campaignId], where: sql`status = 'running'` })
      .returning(columns);
    if (created) return created;

    const [live] = await db
      .select(columns)
      .from(campaignRun)
      .where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.status, 'running')))
      .limit(1);
    if (live) return live;
  }
  throw new Error(`ensureRun: no live run for campaign ${campaignId} after two attempts`);
}

/** Starts a broadcast, now or at a time. Does not send: the drain picks it up on its next minute. */
export async function startBroadcast(
  restaurantId: string,
  campaignId: string,
  scheduledFor: Date | null = null
): Promise<StartResult> {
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

  // A start is charged once, as a draft leaves draft: moving a scheduled time, or
  // sending a scheduled campaign now, is the same start. The day's limit first,
  // handed back if the compare-and-set loses: a refused start then leaves the
  // campaign untouched, which a rollback write could not promise.
  const limitKey = `broadcast:${restaurantId}:send`;
  const charged = existing.status === 'draft';
  if (charged && !(await consumeRateLimit(limitKey, SENDS_PER_DAY, 86_400))) {
    return { ok: false, reason: 'rate-limited' };
  }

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
    .returning({ id: campaign.id });
  if (started.length === 0) {
    if (charged) await refundRateLimit(limitKey);
    return { ok: false, reason: 'not-startable' };
  }

  if (scheduledFor) return { ok: true, scheduled: true };

  await ensureRun(campaignId, recipients);
  return { ok: true, scheduled: false };
}

/**
 * Stops a broadcast and its live run in one statement, so no crash can leave a
 * run `running` under a cancelled campaign (it would block every later run
 * through `campaign_run_live_uq`). Recipients already reached stay reached;
 * stranded offers need no cleanup.
 */
export async function cancelBroadcast(restaurantId: string, campaignId: string): Promise<boolean> {
  const cancelled = await db.execute<{ n: number }>(sql`
    with stopped as (
      update ${campaign} set "status" = 'cancelled'
      where ${campaign}."id" = ${campaignId} and ${campaign}."restaurant_id" = ${restaurantId}
        and ${campaign}."type" = 'broadcast' and ${campaign}."status" <> 'sent'
      returning ${campaign}."id"
    ), run as (
      update ${campaignRun} set "status" = 'cancelled', "finished_at" = now()
      from stopped
      where ${campaignRun}."campaign_id" = stopped."id" and ${campaignRun}."status" = 'running'
    )
    select count(*)::int as "n" from stopped
  `);
  return cancelled.rows[0].n > 0;
}

/** The composed email, built by the catalogue the drain sends through, so a preview cannot drift. */
async function buildSample(restaurantId: string, found: BroadcastSummary, origin: string) {
  const [rest] = await db.select().from(restaurant).where(eq(restaurant.id, restaurantId)).limit(1);
  if (!rest) return null;

  const gift = found.templateId ? await libraryTemplate(restaurantId, found.templateId) : undefined;

  return compose(
    {
      type: 'broadcast',
      copy: { subject: found.subject, body: found.body, smsBody: found.smsBody },
      offer: gift ? { token: 'sample', gift } : null
    },
    rest,
    { name: 'there', unsubscribeToken: 'sample' },
    origin
  ).email();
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
