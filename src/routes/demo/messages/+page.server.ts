import { generateOfferToken } from '$lib/server/codes';
import { giftsToShow } from '$lib/server/offer-items';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, demoVisitor, ensureDemoRestaurant } from '$lib/server/demo';
import { compose, type Message } from '$lib/server/messages';
import { segments, sendsSms } from '$lib/sms';
import { firstName } from '$lib/guest-name';
import { findAutomation } from '$lib/server/automations';
import { demoProgress } from '$lib/components/demo/steps';
import type { PageServerLoad } from './$types';

/**
 * Every message the demo's welcome automation sends, composed as the real
 * sends compose them. Only the welcome pair is really sent; the reminder and
 * the review request are previews and the page says so. Which channels a
 * stage uses is read from the campaign's columns, never described in prose.
 */
export const load: PageServerLoad = async ({ cookies, url }) => {
  const rest = await ensureDemoRestaurant();

  // The visitor's own offer when there is one, sample data otherwise.
  const visitor = await demoVisitor(rest.id, cookies.get(DEMO_OFFER_COOKIE));

  const welcome = await findAutomation(rest.id, 'welcome');

  // The gifts still open to the visitor, or the welcome's whole set: every
  // preview is built from the list, as the real sends are.
  const gifts = visitor
    ? giftsToShow(visitor.items, visitor.chosenItemId)
    : (welcome?.offers ?? []).map((o) => ({ description: o.description, promoCode: o.promoCode }));
  // The visitor's own offer, or a real-length stand-in: a short placeholder
  // would leave the text room the real send has to clamp, and report a segment
  // count no real message has. The previews are sandboxed, so no link is followed.
  const offer = { token: visitor?.token ?? generateOfferToken() };
  const guest = {
    name: visitor?.name ?? 'Sofia',
    unsubscribeToken: visitor?.unsubscribeToken ?? 'sample'
  };

  /** One stage's two messages, composed as the real send composes them. */
  const render = (message: Message, texts: boolean, live = false) => {
    const composed = compose(message, rest, guest, url.origin);
    const email = composed.email();
    const sms = texts ? composed.sms() : null;
    return {
      email: { subject: email.subject, html: email.html },
      sms: sms ? { body: sms.body, segments: segments(sms.body), live } : null
    };
  };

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
      // Only the visitor's own link goes anywhere; the placeholder must not be clickable.
      ...render({ type: 'welcome', offer, gifts }, welcomeTexts, Boolean(visitor)),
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
      ...render({ type: 'reminder', offer, gifts }, reminderTexts),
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
      ...render({ type: 'review-request', offer }, reviewTexts),
      smsOff: reviewTexts
        ? null
        : 'Texts are switched off for this stage, so it goes by email alone.'
    }
  ];

  return {
    name: firstName(guest.name),
    sample: !visitor,
    restaurantName: rest.name,
    clicked: demoProgress(visitor) === 'used',
    hasOffer: Boolean(visitor),
    offerToken: visitor?.token ?? null,
    demoSlug: DEMO_SLUG,
    stages
  };
};
