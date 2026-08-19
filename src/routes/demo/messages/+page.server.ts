import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import { generateOfferToken } from '$lib/server/codes';
import { DEMO_OFFER_COOKIE, ensureDemoRestaurant } from '$lib/server/demo';
import { reminderEmail } from '$lib/server/email/templates/reminder';
import { reviewRequestEmail } from '$lib/server/email/templates/review-request';
import { logoUrl } from '$lib/server/logos';
import { segments } from '$lib/sms';
import { welcomeOfferSms } from '$lib/server/sms/templates/welcome-offer';
import { findWelcomeCampaign, offerExpiry } from '$lib/server/offers';
import type { PageServerLoad } from './$types';

// Every preview below is rendered by the exact same template function the real
// send uses. The welcome text really is sent at signup (when the guest opts in);
// the reminder and review-request emails are the ones the demo never sends.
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

  // Without a visitor offer, preview the text the welcome campaign would send.
  const welcome = await findWelcomeCampaign(rest.id);

  const unsubscribeUrl = `${url.origin}/unsubscribe?token=${visitor?.customer.unsubscribeToken ?? 'sample'}`;
  const offerData = {
    restaurantName: rest.name,
    firstName: visitor?.customer.firstName ?? 'Sofia',
    offerDescription: visitor?.offer.description ?? welcome?.description ?? '',
    code: visitor?.offer.code ?? 'SOL-7X42P9',
    offerUrl: visitor ? `${url.origin}/offer/${visitor.offer.token}` : `${url.origin}/demo`,
    expiresAt: visitor?.offer.expiresAt ?? offerExpiry(welcome?.expiryDays ?? null, rest),
    timeZone: rest.timezone,
    unsubscribeUrl,
    // Carried so the preview keeps matching the real send, which sets this as
    // the Reply-To.
    contactEmail: rest.contactEmail ?? undefined,
    // Same reason. The demo restaurant is fictional and has none, so the footer
    // falls back to CustomersFly's own address — which is the honest one here,
    // since demo mail really is our marketing.
    postalAddress: rest.address ?? undefined,
    // The demo restaurant has no logo either, so this is the monogram masthead
    // on display — the fallback every unbranded restaurant gets.
    logoUrl: logoUrl(url.origin, rest.logoKey)
  };

  // The SMS gets its own URL rather than reusing offerData's. Without a visitor
  // that one falls back to /demo, which is ~30 characters against a real offer
  // link's ~63 — enough shorter that the preview would keep description text a
  // real send has to clamp, and report a segment count no real message has.
  // offerData.offerUrl can't just be changed: the reminder email preview below
  // renders it as a button, and a placeholder token would leave it dead.
  const smsOfferUrl = visitor
    ? `${url.origin}/offer/${visitor.offer.token}`
    : `${url.origin}/offer/${generateOfferToken()}`;
  const welcomeSms = welcomeOfferSms({
    restaurantName: rest.name,
    offerDescription: offerData.offerDescription,
    code: offerData.code,
    offerUrl: smsOfferUrl
  });

  const reminder = reminderEmail(offerData);
  const review = reviewRequestEmail({
    restaurantName: rest.name,
    firstName: offerData.firstName,
    reviewUrl: rest.googleReviewUrl ?? '',
    unsubscribeUrl,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(url.origin, rest.logoKey)
  });

  return {
    firstName: offerData.firstName,
    restaurantName: rest.name,
    redeemed: Boolean(visitor?.offer.redeemedAt),
    welcomeSms: {
      body: welcomeSms.body,
      segments: segments(welcomeSms.body),
      // Only the visitor's own offer link goes anywhere; the placeholder used
      // for length fidelity must not be rendered as a clickable dead link.
      live: Boolean(visitor)
    },
    reminder: { subject: reminder.subject, html: reminder.html },
    review: { subject: review.subject, html: review.html }
  };
};
