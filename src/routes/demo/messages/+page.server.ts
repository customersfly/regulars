import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import { generateOfferToken } from '$lib/server/codes';
import { giftsToShow, offerItemsJson, parseItems } from '$lib/server/offer-items';
import { smsOfferText } from '$lib/offer-text';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, ensureDemoRestaurant } from '$lib/server/demo';
import { reminderEmail } from '$lib/server/email/templates/reminder';
import { reviewRequestEmail } from '$lib/server/email/templates/review-request';
import { welcomeOfferEmail } from '$lib/server/email/templates/welcome-offer';
import { logoUrl } from '$lib/server/logos';
import { segments, sendsSms } from '$lib/sms';
import { firstName } from '$lib/guest-name';
import { welcomeOfferSms } from '$lib/server/sms/templates/welcome-offer';
import { reminderSms } from '$lib/server/sms/templates/reminder';
import { reviewRequestSms } from '$lib/server/sms/templates/review-request';
import { findWelcomeCampaign } from '$lib/server/offers';
import type { PageServerLoad } from './$types';

/**
 * What the walkthrough's second beat shows: every message this restaurant's
 * welcome automation sends, rendered by the exact template functions the real
 * send calls.
 *
 * Two facts about the demo decide the shape of this page, and both are stated
 * on it rather than left to be assumed. The welcome pair really is sent — email
 * and text, at signup, to whatever the visitor typed in. The reminder and the
 * review request are **never** sent during the demo (functional spec §8): they
 * are shown here so the automation is visible without a four-day wait and
 * without a public button that mails strangers.
 *
 * Which channels a stage uses is read from the campaign's own columns rather
 * than described in prose, so the page cannot promise a text the send would not
 * make — the same rule `automation-preview.ts` follows for owners.
 */
export const load: PageServerLoad = async ({ cookies, url }) => {
  const rest = await ensureDemoRestaurant();

  // Use the visitor's own offer data when we have it, sample data otherwise
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let visitor;
  if (token) {
    const [row] = await db
      .select({ offer, items: offerItemsJson(), customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    visitor = row && { ...row, items: parseItems(row.items) };
  }

  // Without a visitor offer, preview what the welcome campaign would send.
  const welcome = await findWelcomeCampaign(rest.id);

  const unsubscribeUrl = `${url.origin}/unsubscribe?token=${visitor?.customer.unsubscribeToken ?? 'sample'}`;
  // The gifts on the visitor's own offer, or what the welcome campaign would
  // hand them. Every offer-bearing preview below is built from this list rather
  // than from one description, the same way the real sends are: a welcome
  // offers the whole set until the guest picks one, and each gift keeps its own code (decisions.md §52).
  // The demo's own set is one — its walkthrough is about the loop, not about
  // how many vouchers fit in a message — so these previews normally draw one.
  const offers = visitor
    ? giftsToShow(visitor.items, visitor.offer.chosenItemId)
    : (welcome?.offers ?? []).map((o) => ({
        description: o.description,
        promoCode: o.promoCode
      }));

  const offerData = {
    restaurantName: rest.name,
    name: visitor?.customer.name ?? 'Sofia',
    offers,
    offerUrl: visitor ? `${url.origin}/go/${visitor.offer.token}` : `${url.origin}/demo`,
    // The demo restaurant has both doors, and the button says so.
    redemption: rest.redemption,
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
    logoUrl: logoUrl(url.origin, rest)
  };

  // The texts get their own URLs rather than reusing offerData's. Without a
  // visitor that one falls back to /demo, which is ~30 characters against a real
  // tracked link's ~61 — enough shorter that the preview would keep description
  // text a real send has to clamp, and report a segment count no real message
  // has. offerData.offerUrl can't just be changed: the email previews below
  // render it as a button, and a placeholder token would leave it dead.
  const smsOfferUrl = visitor
    ? `${url.origin}/go/${visitor.offer.token}`
    : `${url.origin}/go/${generateOfferToken()}`;
  // The review text carries the /review short link, never the raw Google URL —
  // see `reviewRequestSms`. There is no live one to use: a review request is
  // never issued in the demo, so this is a real-length placeholder and the
  // preview must not render it as a link.
  const smsReviewUrl = `${url.origin}/review/${generateOfferToken()}`;

  const withSms = (message: { body: string }, live = false) => ({
    body: message.body,
    segments: segments(message.body),
    live
  });

  const welcomeTexts = sendsSms(welcome?.channels ?? 'email');
  const reminderTexts = sendsSms(welcome?.reminderChannels ?? 'email');
  const reviewTexts = sendsSms(welcome?.reviewChannels ?? 'both');

  const stages = [
    {
      id: 'welcome',
      label: 'The welcome offer',
      when: 'The moment you sign up',
      condition: null,
      // The one stage the demo really sends. Everything below it is a preview,
      // and the page says which is which.
      live: true,
      email: pick(welcomeOfferEmail(offerData)),
      sms: welcomeTexts
        ? withSms(
            welcomeOfferSms({
              restaurantName: rest.name,
              ...smsOfferText(offers),
              offerUrl: smsOfferUrl
            }),
            // Only the visitor's own offer link goes anywhere; the placeholder
            // used for length fidelity must not be a dead clickable link.
            Boolean(visitor)
          )
        : null,
      smsOff: welcomeTexts
        ? null
        : 'Texts are switched off for this message, so it goes by email alone.'
    },
    {
      id: 'reminder',
      label: 'The nudge',
      when: 'Four days later',
      condition: 'Only while the ordering link is still unused — one reminder, never two',
      live: false,
      email: pick(reminderEmail(offerData)),
      // Read from the column, not asserted: the reminder's texts start off for
      // every restaurant, because a reminder is an unprompted second message
      // and each text costs money.
      sms: reminderTexts
        ? withSms(
            reminderSms({
              restaurantName: rest.name,
              ...smsOfferText(offers),
              offerUrl: smsOfferUrl
            })
          )
        : null,
      smsOff: reminderTexts
        ? null
        : 'This one goes by email alone. Texts for the reminder start switched off for every restaurant — it is an unprompted second message, and each text costs money.'
    },
    {
      id: 'review',
      label: 'The review request',
      when: 'One to three days after the ordering link is tapped',
      condition: 'Timed off the tap rather than the offer, so the ask lands after the meal',
      live: false,
      email: pick(
        reviewRequestEmail({
          restaurantName: rest.name,
          name: offerData.name,
          // The email carries the raw Google URL, as the real send does; only
          // the text uses the /review short link.
          reviewUrl: rest.googleReviewUrl ?? '',
          unsubscribeUrl,
          contactEmail: rest.contactEmail ?? undefined,
          postalAddress: rest.address ?? undefined,
          logoUrl: logoUrl(url.origin, rest)
        })
      ),
      sms: reviewTexts
        ? withSms(reviewRequestSms({ restaurantName: rest.name, reviewUrl: smsReviewUrl }))
        : null,
      smsOff: reviewTexts
        ? null
        : 'Texts are switched off for this stage, so it goes by email alone.'
    }
  ];

  return {
    name: firstName(offerData.name),
    sample: !visitor,
    restaurantName: rest.name,
    // Either door: the visitor has used their gift, so the next beat is the
    // dashboard rather than the link.
    clicked: Boolean(visitor?.offer.clickedAt || visitor?.offer.redeemedAt),
    hasOffer: Boolean(visitor),
    offerToken: visitor?.offer.token ?? null,
    demoSlug: DEMO_SLUG,
    stages
  };
};

/** The two fields a preview needs off an EmailMessage; the text part has no screen. */
function pick(message: { subject: string; html: string }) {
  return { subject: message.subject, html: message.html };
}
