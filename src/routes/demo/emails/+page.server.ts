import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE, ensureDemoRestaurant } from '$lib/server/demo';
import { reminderEmail } from '$lib/server/email/templates/reminder';
import { reviewRequestEmail } from '$lib/server/email/templates/review-request';
import { offerExpiresAt } from '$lib/server/time';
import type { PageServerLoad } from './$types';

// These automated emails are never actually sent by the demo — the previews
// below are rendered by the exact same template functions the real sends use.
export const load: PageServerLoad = async ({ cookies, url }) => {
  const rest = await ensureDemoRestaurant();

  // Use the visitor's own offer data when we have it, sample data otherwise
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let visitor;
  if (token) {
    const [row] = await db
      .select({ offer, customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    visitor = row;
  }

  const unsubscribeUrl = `${url.origin}/unsubscribe?token=${visitor?.customer.unsubscribeToken ?? 'sample'}`;
  const offerData = {
    restaurantName: rest.name,
    firstName: visitor?.customer.firstName ?? 'Sofia',
    offerDescription: visitor?.offer.description ?? rest.offerDescription,
    code: visitor?.offer.code ?? 'SOL-7X42P9',
    offerUrl: visitor ? `${url.origin}/offer/${visitor.offer.token}` : `${url.origin}/demo`,
    expiresAt:
      visitor?.offer.expiresAt ?? offerExpiresAt(new Date(), rest.offerExpiryDays, rest.timezone),
    timeZone: rest.timezone,
    unsubscribeUrl
  };

  const reminder = reminderEmail(offerData);
  const review = reviewRequestEmail({
    restaurantName: rest.name,
    firstName: offerData.firstName,
    // Placeholder until restaurants carry a real Google review link (Phase 2)
    reviewUrl: 'https://maps.google.com/?q=Trattoria+Sole+reviews',
    unsubscribeUrl
  });

  return {
    firstName: offerData.firstName,
    redeemed: Boolean(visitor?.offer.redeemedAt),
    reminder: { subject: reminder.subject, html: reminder.html },
    review: { subject: review.subject, html: review.html }
  };
};
