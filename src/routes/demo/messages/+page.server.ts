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
 * Every message the demo's welcome automation sends, rendered by the real
 * template functions. Only the welcome pair is really sent; the reminder and
 * the review request are previews and the page says so. Which channels a
 * stage uses is read from the campaign's columns, never described in prose.
 */
export const load: PageServerLoad = async ({ cookies, url }) => {
  const rest = await ensureDemoRestaurant();

  // The visitor's own offer when there is one, sample data otherwise.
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

  const welcome = await findWelcomeCampaign(rest.id);

  const unsubscribeUrl = `${url.origin}/unsubscribe?token=${visitor?.customer.unsubscribeToken ?? 'sample'}`;
  // The gifts still open to the visitor, or the welcome's whole set: every
  // preview is built from the list, as the real sends are.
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
    redemption: rest.redemption,
    unsubscribeUrl,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(url.origin, rest),
    accent: rest.accent
  };

  // The texts build a real-length /go URL: the /demo fallback is ~30 characters
  // shorter than a tracked link, which would leave room the real send has to
  // clamp and report a segment count no real message has.
  const smsOfferUrl = visitor
    ? `${url.origin}/go/${visitor.offer.token}`
    : `${url.origin}/go/${generateOfferToken()}`;
  // A real-length placeholder: no review request is ever issued in the demo,
  // and the preview must not render it as a link.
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
      // The one stage the demo really sends.
      live: true,
      email: pick(welcomeOfferEmail(offerData)),
      sms: welcomeTexts
        ? withSms(
            welcomeOfferSms({
              restaurantName: rest.name,
              ...smsOfferText(offers),
              offerUrl: smsOfferUrl
            }),
            // Only the visitor's own link goes anywhere; the placeholder must not be clickable.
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
      condition: 'Only while the ordering link is still unused. One reminder, never two',
      live: false,
      email: pick(reminderEmail(offerData)),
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
        : 'This one goes by email alone. Texts for the reminder start switched off for every restaurant. It is an unprompted second message, and each text costs money.'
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
          // The email carries the raw Google URL; only the text uses the /review link.
          reviewUrl: rest.googleReviewUrl ?? '',
          unsubscribeUrl,
          contactEmail: rest.contactEmail ?? undefined,
          postalAddress: rest.address ?? undefined,
          logoUrl: logoUrl(url.origin, rest),
          accent: rest.accent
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
    // Either door counts as used.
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
