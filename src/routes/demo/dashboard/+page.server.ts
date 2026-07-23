import { count, eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import {
  DEMO_BASELINE,
  DEMO_OFFER_COOKIE,
  ensureDemoRestaurant,
  purgeDemoData
} from '$lib/server/demo';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await purgeDemoData();
  const rest = await ensureDemoRestaurant();

  // Live demo activity (everything is ≤7 days old thanks to the purge),
  // layered on top of the seeded baseline constants
  const [cust] = await db
    .select({ signups: count() })
    .from(customer)
    .where(eq(customer.restaurantId, rest.id));
  const [off] = await db
    .select({
      issued: count(),
      welcomeSent: sql<number>`count(*) filter (where ${offer.welcomeSentAt} is not null)`,
      redeemed: count(offer.redeemedAt),
      recordedCents: sql<number>`coalesce(sum(${offer.checkAmountCents}), 0)`,
      redeemedNoCheck: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null and ${offer.checkAmountCents} is null)`
    })
    .from(offer)
    .where(eq(offer.restaurantId, rest.id));

  const liveSignups = Number(cust.signups);
  const liveIssued = Number(off.issued);
  const liveWelcomeSent = Number(off.welcomeSent);
  const liveRedeemed = Number(off.redeemed);
  const liveRecordedCents = Number(off.recordedCents);
  const liveRedeemedNoCheck = Number(off.redeemedNoCheck);

  const b = DEMO_BASELINE;
  const signups = b.totalSignups + liveSignups;
  const offersIssued = b.totalSignups + liveIssued;
  const redeemed = b.offersRedeemed + liveRedeemed;
  const recordedCents = b.recordedRevenueCents + liveRecordedCents;
  const redeemedNoCheck = b.offersRedeemed - b.checksRecorded + liveRedeemedNoCheck;

  // Visitor's own activity, for the "That's you" rows
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let visitor = null;
  if (token) {
    const [row] = await db
      .select({ offer, customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    if (row) {
      visitor = {
        firstName: row.customer.firstName,
        redeemedAt: row.offer.redeemedAt,
        checkAmountCents: row.offer.checkAmountCents
      };
    }
  }

  return {
    restaurantName: rest.name,
    metrics: {
      signups,
      signupsThisWeek: b.signupsThisWeek + liveSignups,
      welcomeSent: b.welcomeEmailsSent + liveWelcomeSent,
      redeemed,
      redemptionRate: redeemed / offersIssued,
      repeatVisits: redeemed,
      recordedCents,
      // Spec §6: recorded + (redemptions without a check × average check)
      estimatedCents: recordedCents + redeemedNoCheck * rest.avgCheckCents,
      reviewRequestsSent: b.reviewRequestsSent,
      reviewLinkClicks: b.reviewLinkClicks,
      googleStart: b.googleReviewsStart,
      googleCurrent: b.googleReviewsCurrent
    },
    visitor
  };
};
