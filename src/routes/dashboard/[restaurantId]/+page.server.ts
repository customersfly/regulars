import { fail } from '@sveltejs/kit';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, message, offer, reviewCountEntry, user } from '$lib/server/db/schema';
import { findWelcomeCampaign } from '$lib/server/offers';
import { requireMembership } from '$lib/server/membership';
import { issueStaffCredential, staffEmailFor } from '$lib/server/staff';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.restaurantId);

  // Only the two campaign-scoped queries wait on this; the rest start now.
  // Awaiting it up front would have put a whole round trip in front of five
  // queries that never look at the result.
  const welcomeCampaign = findWelcomeCampaign(rest.id);

  const [
    [signups],
    [offers],
    [welcomeSent],
    [reviewRequests],
    [firstReading],
    [latestReading],
    [staffUser]
  ] = await Promise.all([
      // Both signup figures in one pass; customer_createdAt_idx serves the filter.
      db
        .select({
          total: count(),
          thisWeek: sql<number>`count(*) filter (where ${customer.createdAt} >= now() - interval '7 days')`
        })
        .from(customer)
        .where(eq(customer.restaurantId, rest.id)),

      // Scoped to the welcome campaign, like the demo dashboard, so these stay
      // a welcome-funnel story once broadcasts can issue offers too.
      welcomeCampaign.then((welcome) =>
        db
          .select({
            issued: count(),
            redeemed: count(offer.redeemedAt),
            recordedCents: sql<number>`coalesce(sum(${offer.checkAmountCents}), 0)`,
            redeemedNoCheck: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null and ${offer.checkAmountCents} is null)`
          })
          .from(offer)
          .where(
            welcome
              ? and(eq(offer.restaurantId, rest.id), eq(offer.campaignId, welcome.campaignId))
              : eq(offer.restaurantId, rest.id)
          )
      ),

      // The welcome send is the 'initial' message, counted from the ledger
      // rather than correlated against each offer. Campaign-scoped like the
      // aggregate above, so this stays a welcome-funnel figure once broadcasts
      // can issue offers of their own.
      welcomeCampaign.then((welcome) =>
        db
          .select({ sent: count() })
          .from(message)
          .where(
            and(
              eq(message.restaurantId, rest.id),
              eq(message.kind, 'initial'),
              eq(message.channel, 'email'),
              eq(message.status, 'sent'),
              ...(welcome ? [eq(message.campaignId, welcome.campaignId)] : [])
            )
          )
      ),

      db
        .select({ sent: count() })
        .from(message)
        .where(
          and(
            eq(message.restaurantId, rest.id),
            eq(message.kind, 'review-request'),
            eq(message.channel, 'email'),
            // A claimed-but-unsent row is not a request the guest received.
            eq(message.status, 'sent')
          )
        ),

      // Readings are append-only, so the oldest is the baseline and the newest
      // is where the restaurant stands now.
      db
        .select({ count: reviewCountEntry.count, createdAt: reviewCountEntry.createdAt })
        .from(reviewCountEntry)
        .where(eq(reviewCountEntry.restaurantId, rest.id))
        .orderBy(asc(reviewCountEntry.createdAt))
        .limit(1),
      db
        .select({
          count: reviewCountEntry.count,
          rating: reviewCountEntry.rating,
          createdAt: reviewCountEntry.createdAt
        })
        .from(reviewCountEntry)
        .where(eq(reviewCountEntry.restaurantId, rest.id))
        .orderBy(desc(reviewCountEntry.createdAt))
        .limit(1),

      db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, staffEmailFor(rest.slug)))
        .limit(1)
    ]);

  const issued = Number(offers.issued);
  const redeemed = Number(offers.redeemed);
  const recordedCents = Number(offers.recordedCents);

  return {
    restaurantName: rest.name,
    slug: rest.slug,
    paused: rest.pausedAt !== null,
    timezone: rest.timezone,
    hasPlaceId: Boolean(rest.googlePlaceId),
    metrics: {
      signups: Number(signups.total),
      signupsThisWeek: Number(signups.thisWeek),
      welcomeSent: Number(welcomeSent.sent),
      redeemed,
      // Null rather than 0/0. A restaurant that has issued nothing has no rate,
      // and NaN renders as "NaN%".
      redemptionRate: issued > 0 ? redeemed / issued : null,
      recordedCents,
      estimatedCents: recordedCents + Number(offers.redeemedNoCheck) * rest.avgCheckCents,
      avgCheckCents: rest.avgCheckCents,
      reviewRequestsSent: Number(reviewRequests.sent)
    },
    reviews: latestReading
      ? {
          start: firstReading?.count ?? latestReading.count,
          current: latestReading.count,
          rating: latestReading.rating,
          // One reading is a baseline, not a trend — the page says so.
          readings: firstReading && firstReading.createdAt < latestReading.createdAt ? 2 : 1,
          since: firstReading?.createdAt ?? latestReading.createdAt,
          updatedAt: latestReading.createdAt
        }
      : null,
    staff: { email: staffEmailFor(rest.slug), exists: Boolean(staffUser) }
  };
};

export const actions: Actions = {
  /**
   * Rotate the shared staff password (functional spec §3). The admin action of
   * the same name calls the identical helper; the only difference is how each
   * route establishes the right to do it — `/admin` by the admin guard, here by
   * re-checking the membership named in the URL. The parent layout's check does
   * not cover this: a POST to a form action runs no parent load.
   */
  rotateStaff: async (event) => {
    const rest = await requireMembership(event, event.params.restaurantId);
    try {
      const credential = await issueStaffCredential(rest);
      return { credential: true, ...credential };
    } catch (e) {
      console.error('dashboard: staff credential failed:', e);
      return fail(500, { message: "We couldn't set a new staff password just now." });
    }
  }
};
