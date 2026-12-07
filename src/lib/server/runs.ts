import { and, asc, eq, exists, inArray, lte, ne, notExists, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	campaign,
	campaignRun,
	customer,
	message,
	offerTemplate,
	restaurant,
	type Campaign,
	type Channel,
	type Restaurant
} from '#lib/server/db/schema.js';
import { deliver, type DeliveryOutcome } from '#lib/server/delivery.js';
import {
	configuredChannels,
	notSentInRun,
	owedColumns,
	owedOn,
	reachableOn,
	sendsAutomations,
	sendsEmail,
	sendsSms,
	type NotReached,
	type OpenChannels
} from '#lib/server/eligibility.js';
import { compose, type GuestMessage } from '#lib/server/messages.js';
import { campaignGifts, giftsOf, issueOffer, type GiftTemplate } from '#lib/server/offers.js';
import { enqueueBatch } from '#lib/server/queue.js';

/**
 * A `campaign_run` is one execution of a broadcast or of a day's birthdays. It is worked in
 * batches: each selects guests the run still owes, issues their offer, sends every leg through
 * `deliver` (whose claim on `message_run_claim_uq` makes a repeated batch harmless), and the
 * batch that finds nobody owed closes the run. With the `SENDS` queue a batch re-queues the
 * next; without it the same batches run in a loop.
 */

/**
 * Guests per batch. A Worker on the Free plan may make 50 subrequests per request, and a guest
 * on both channels is two provider calls, so 20 guests stay under it with room to spare.
 */
export const BATCH_SIZE = 20;
/**
 * A batch's clock. Twenty guests at ~300ms a call take 6 to 12 seconds; the margin is for a
 * slow provider, and a batch cut short simply leaves the rest owed for the next.
 */
export const BATCH_BUDGET_MS = 20_000;
/** The pause before a queued run's next batch, so other runs' batches interleave. */
export const BATCH_DELAY_SECONDS = 2;

export type Run = typeof campaignRun.$inferSelect;

/** What one batch did, leg by leg. `unsent` legs were given back and are still owed. */
export interface BatchCounts {
	sent: number;
	failed: number;
	skipped: number;
	unsent: number;
	errors: number;
}

/**
 * `more`: it sent and guests remain. `closed`: nobody is owed and the run is done (or was
 * already). `stopped`: the campaign, run or restaurant may no longer send. `stalled`: guests
 * remain but nothing went out (a throttle, the day's text cap, no provider): the hourly job
 * picks the run up again later rather than spinning on it.
 */
export type BatchStatus = 'more' | 'closed' | 'stopped' | 'stalled';

export interface BatchResult extends BatchCounts {
	status: BatchStatus;
}

const noCounts = (): BatchCounts => ({ sent: 0, failed: 0, skipped: 0, unsent: 0, errors: 0 });

function add(into: BatchCounts, from: BatchCounts): void {
	for (const key of Object.keys(into) as (keyof BatchCounts)[]) into[key] += from[key];
}

/**
 * The live run of a campaign: inserted, or the one already running. `campaign_run_live_uq`
 * makes two concurrent callers share one. Two passes, because the winner's run can close
 * between our lost insert and our lookup.
 */
export async function openRun(campaignId: string, plannedRecipients: number): Promise<Run> {
	for (let pass = 0; pass < 2; pass++) {
		const [created] = await db()
			.insert(campaignRun)
			.values({ campaignId, plannedRecipients })
			.onConflictDoNothing()
			.returning();
		if (created) return created;
		const [live] = await db()
			.select()
			.from(campaignRun)
			.where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.status, 'running')))
			.limit(1);
		if (live) return live;
	}
	throw new Error(`openRun: no live run for campaign ${campaignId}`);
}

/**
 * The day's run of a daily automation (`campaign_run_day_uq`): created, or the one this day
 * already started. Null once the day's run is done. An earlier day still running is closed
 * first: its guests are not carried over, and it would hold `campaign_run_live_uq`.
 */
export async function openDayRun(
	campaignId: string,
	localDate: string,
	plannedRecipients: () => Promise<number>
): Promise<Run | null> {
	const today = async () => {
		const [row] = await db()
			.select()
			.from(campaignRun)
			.where(and(eq(campaignRun.campaignId, campaignId), eq(campaignRun.localDate, localDate)))
			.limit(1);
		return row;
	};
	const found = await today();
	if (found) return found.status === 'running' ? found : null;

	await db()
		.update(campaignRun)
		.set({ status: 'done', finishedAt: new Date() })
		.where(
			and(
				eq(campaignRun.campaignId, campaignId),
				eq(campaignRun.status, 'running'),
				ne(campaignRun.localDate, localDate)
			)
		);
	const [created] = await db()
		.insert(campaignRun)
		.values({ campaignId, localDate, plannedRecipients: await plannedRecipients() })
		.onConflictDoNothing()
		.returning();
	if (created) return created;
	const winner = await today();
	return winner?.status === 'running' ? winner : null;
}

const qb = new QueryBuilder();

/** The birthday automation's claim: nothing on this channel from any of its runs this year. */
function notReachedThisYear(campaignId: string, year: number): NotReached {
	return (channel) =>
		notExists(
			qb
				.select({ one: sql`1` })
				.from(message)
				.innerJoin(campaignRun, eq(campaignRun.id, message.runId))
				.where(
					and(
						eq(message.customerId, customer.id),
						eq(message.channel, channel),
						eq(campaignRun.campaignId, campaignId),
						sql`extract(year from ${campaignRun.localDate}) = ${year}`
					)
				)
		);
}

/** Who a run is for, reached or not, as a `where` over `customer`, and what reaching means. */
export interface RunAudience {
	where: SQL;
	notReached: NotReached;
}

/**
 * A broadcast's audience is the list as it stood when the run started, on a channel it uses.
 * A birthday's is today's birthdays (`local_date`'s month and day, so Feb 29 only in a leap
 * year), each reached at most once a year.
 */
export function runAudience(
	run: Pick<Run, 'id' | 'startedAt' | 'localDate'>,
	from: Pick<Campaign, 'id' | 'type' | 'channels' | 'restaurantId'>
): RunAudience {
	const base = and(eq(customer.restaurantId, from.restaurantId), reachableOn(from.channels))!;
	if (from.type === 'birthday' && run.localDate) {
		const [year, month, day] = run.localDate.split('-').map(Number);
		return {
			where: and(base, eq(customer.birthdayMonth, month), eq(customer.birthdayDay, day))!,
			notReached: notReachedThisYear(from.id, year)
		};
	}
	return {
		where: and(base, lte(customer.createdAt, run.startedAt))!,
		notReached: notSentInRun(run.id)
	};
}

/** The channels this campaign uses that have a provider: the only ones a batch may claim on. */
function openFor(channels: Campaign['channels']): OpenChannels {
	const configured = configuredChannels();
	return {
		email: sendsEmail(channels) && configured.email,
		sms: sendsSms(channels) && configured.sms !== false
	};
}

interface RunContext {
	run: Run;
	campaign: Campaign;
	restaurant: Restaurant;
}

async function loadRun(runId: string): Promise<RunContext | undefined> {
	const [row] = await db()
		.select({ run: campaignRun, campaign, restaurant })
		.from(campaignRun)
		.innerJoin(campaign, eq(campaign.id, campaignRun.campaignId))
		.innerJoin(restaurant, eq(restaurant.id, campaign.restaurantId))
		.where(eq(campaignRun.id, runId))
		.limit(1);
	return row;
}

/** Whether the run may still send: checked at the start of every batch, so a stop takes effect there. */
function maySend({ campaign: c, restaurant: r }: RunContext): boolean {
	const live = c.type === 'broadcast' ? c.status === 'sending' : c.status === 'active';
	return live && sendsAutomations(r);
}

/** The gift each guest's offer is issued with: none for an announcement. */
async function plannedGift(c: Campaign): Promise<GiftTemplate | null | undefined> {
	if (c.type === 'broadcast') {
		if (!c.templateId) return null;
		const [template] = await db()
			.select({
				id: offerTemplate.id,
				position: offerTemplate.position,
				description: offerTemplate.description,
				promoCode: offerTemplate.promoCode,
				orderingUrl: offerTemplate.orderingUrl
			})
			.from(offerTemplate)
			.where(eq(offerTemplate.id, c.templateId));
		return template;
	}
	// A birthday sends the first live gift of its set, as the owner's page lists it.
	return (await campaignGifts(c.id))[0];
}

/**
 * Sends one batch of a run, until `deadline` at the latest. Never throws for one guest: their
 * error is counted and the rest go on. Deliver's claim is what makes a batch safe to repeat, so
 * a redelivered queue message or two overlapping drivers send each leg once.
 */
export async function sendBatch(
	runId: string,
	{ origin, deadline }: { origin: string; deadline: number }
): Promise<BatchResult> {
	const counts = noCounts();
	const context = await loadRun(runId);
	if (!context || context.run.status !== 'running') return { status: 'closed', ...counts };
	if (!maySend(context)) return { status: 'stopped', ...counts };
	const { run, campaign: c, restaurant: r } = context;

	const open = openFor(c.channels);
	const audience = runAudience(run, c);
	const gift = await plannedGift(c);
	// A birthday with every gift retired has nothing to give; it waits for the owner.
	if (gift === undefined || (!open.email && !open.sms)) return { status: 'stalled', ...counts };

	const rows = await db()
		.select({
			id: customer.id,
			name: customer.name,
			email: customer.email,
			phone: customer.phone,
			unsubscribeToken: customer.unsubscribeToken,
			...owedColumns(c.channels, audience.notReached)
		})
		.from(customer)
		.where(and(audience.where, owedOn(c.channels, audience.notReached, open)))
		.orderBy(asc(customer.createdAt), asc(customer.id))
		.limit(BATCH_SIZE);

	for (const guest of rows) {
		if (Date.now() >= deadline) break;
		const legs = (['email', 'sms'] as const).filter((channel) =>
			channel === 'email' ? open.email && guest.owesEmail : open.sms && guest.owesSms
		);
		if (legs.length === 0) continue;
		try {
			// Issued before the claim: a crash between the two leaves an offer the next batch adopts.
			let offerId: string | null = null;
			let said: GuestMessage;
			const copy = { subject: c.subject ?? '', body: c.body ?? '', smsBody: c.smsBody ?? '' };
			if (gift) {
				const { offer } = await issueOffer(db(), {
					restaurantId: r.id,
					customerId: guest.id,
					campaignId: c.id,
					runId: run.id,
					templates: [gift]
				});
				offerId = offer.id;
				// The offer's own snapshot: an adopted offer keeps the words it was issued with.
				const [issued] = await giftsOf(offer.id);
				said =
					c.type === 'birthday'
						? { kind: 'birthday', token: offer.token, gift: issued }
						: { kind: 'broadcast', copy, offer: { token: offer.token, gift: issued } };
			} else {
				said = { kind: 'broadcast', copy, offer: null };
			}
			const composed = compose(said, r, guest, origin);
			for (const channel of legs) {
				if (channel === 'sms' && !open.sms) continue;
				const outcome = await deliver({
					channel,
					kind: said.kind,
					restaurant: r,
					customer: guest,
					campaignId: c.id,
					offerId,
					runId: run.id,
					message: composed
				});
				tally(counts, open, channel, outcome);
			}
		} catch (e) {
			counts.errors += 1;
			console.error(`runs: ${run.id}/${guest.id} failed:`, e);
		}
	}

	if (await closeRun(context, audience)) return { status: 'closed', ...counts };
	const progressed = counts.sent + counts.failed + counts.skipped > 0;
	return { status: progressed ? 'more' : 'stalled', ...counts };
}

/** Counts a leg and closes its channel for the rest of the batch on a refusal that would repeat. */
function tally(
	counts: BatchCounts,
	open: OpenChannels,
	channel: Channel,
	outcome: DeliveryOutcome
) {
	if (outcome.status === 'claimed-elsewhere') return;
	counts[outcome.status] += 1;
	if (outcome.status === 'unsent') open[channel] = false;
}

/**
 * Closes the run once nobody is owed on a channel with a provider and no claim is in flight,
 * and marks a broadcast sent in the same statement, so no crash leaves one `sending` behind a
 * finished run. The compare-and-set on `status = 'running'` makes one caller the winner; a
 * birthday's campaign is `active` and the second update leaves it alone.
 */
async function closeRun({ run, campaign: c }: RunContext, audience: RunAudience): Promise<boolean> {
	const nobodyOwed = notExists(
		qb
			.select({ one: sql`1` })
			.from(customer)
			.where(and(audience.where, owedOn(c.channels, audience.notReached, openFor(c.channels))))
	);
	const inFlight = exists(
		qb
			.select({ one: sql`1` })
			.from(message)
			.where(and(eq(message.runId, run.id), eq(message.status, 'pending')))
	);
	const [row] = await db().execute<{ n: number }>(
		sql`
			with closed as (
				update ${campaignRun} set "status" = 'done', "finished_at" = now()
				where ${campaignRun.id} = ${run.id} and ${campaignRun.status} = 'running'
					and ${nobodyOwed} and not ${inFlight}
				returning "campaign_id"
			), sent as (
				update ${campaign} set "status" = 'sent', "sent_at" = now()
				from closed where ${campaign.id} = closed."campaign_id" and ${campaign.status} = 'sending'
			)
			select count(*)::int as "n" from closed
		`,
		'objects'
	);
	return row.n > 0;
}

/** A run's progress, all queued or as far as `deadline` allowed when sent inline. */
export interface DriveResult extends BatchCounts {
	status: BatchStatus | 'queued';
}

/**
 * Starts a run moving: with the `SENDS` queue, its first batch is queued and the consumer
 * carries it from there; without, batches run here until the run is done, stuck or out of
 * time, and the hourly job carries on with what is left.
 */
export async function driveRun(
	runId: string,
	{ origin, deadline }: { origin: string; deadline: number }
): Promise<DriveResult> {
	if (await enqueueBatch(runId)) return { status: 'queued', ...noCounts() };
	const totals = noCounts();
	let status: BatchStatus = 'more';
	while (status === 'more' && Date.now() < deadline) {
		const batch = await sendBatch(runId, { origin, deadline });
		add(totals, batch);
		status = batch.status;
	}
	return { status, ...totals };
}

/** The queue consumer's step: one batch, then the next queued if guests remain. */
export async function stepRun(runId: string, origin: string): Promise<BatchResult> {
	const batch = await sendBatch(runId, { origin, deadline: Date.now() + BATCH_BUDGET_MS });
	if (batch.status === 'more') await enqueueBatch(runId, BATCH_DELAY_SECONDS);
	return batch;
}

/** A run as the campaign screens show it, from the ledger. Message counts, both channels. */
export interface RunCounts {
	/** Guests with any settled row in the run. */
	reached: number;
	sent: number;
	failed: number;
	skipped: number;
	pending: number;
}

/** The ledger's counts for each run, keyed by run id; a run with no rows is absent. */
export async function runCounts(runIds: string[]): Promise<Map<string, RunCounts>> {
	if (runIds.length === 0) return new Map();
	const rows = await db()
		.select({
			runId: sql<string>`${message.runId}`,
			reached: sql<number>`count(distinct ${message.customerId}) filter (where ${message.status} <> 'pending')::int`,
			sent: sql<number>`count(*) filter (where ${message.status} = 'sent')::int`,
			failed: sql<number>`count(*) filter (where ${message.status} = 'failed')::int`,
			skipped: sql<number>`count(*) filter (where ${message.status} = 'skipped')::int`,
			pending: sql<number>`count(*) filter (where ${message.status} = 'pending')::int`
		})
		.from(message)
		.where(inArray(message.runId, runIds))
		.groupBy(message.runId);
	return new Map(rows.map(({ runId, ...counts }) => [runId, counts]));
}

/** Guests a running run still owes on a channel with a provider: the countdown on its page. */
export async function owedCount(runId: string): Promise<number> {
	const context = await loadRun(runId);
	if (!context || context.run.status !== 'running') return 0;
	const audience = runAudience(context.run, context.campaign);
	const [row] = await db()
		.select({ n: sql<number>`count(*)::int` })
		.from(customer)
		.where(
			and(
				audience.where,
				owedOn(context.campaign.channels, audience.notReached, openFor(context.campaign.channels))
			)
		);
	return row.n;
}
