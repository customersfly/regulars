import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';
import { generateOfferToken } from './codes';
import { birthdayEmail } from './email/templates/birthday';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { logoUrl } from './logos';
import { smsOfferText } from '$lib/offer-text';
import { parseRedemption, redeemsInStore } from '$lib/redemption';
import type { AutomationCampaign, AutomationType } from './offers';
import { sendsSms } from './sending';
// The sender's own stage policy: which follow-ups this automation's offers
// get is decided by `STAGE_CAMPAIGN_TYPES`, and the preview derives its stage
// list from it so a policy change cannot leave this page showing a message
// the job no longer sends.
import { stageFollows } from './sequence';
import { birthdaySms } from './sms/templates/birthday';
import { reminderSms } from './sms/templates/reminder';
import { reviewRequestSms } from './sms/templates/review-request';
import { welcomeOfferSms } from './sms/templates/welcome-offer';
import { segments } from '$lib/sms';

/**
 * What an automation actually sends, rendered for the owner to look at.
 *
 * Every preview below comes out of the same template function the real send
 * calls — `welcomeOfferEmail`, `birthdaySms` and the rest are pure functions of
 * plain scalars, so there is no second rendering path that could drift from the
 * first. Only the per-guest parts are stood in for.
 *
 * This is the one thing the campaigns page could not do before: the welcome and
 * birthday messages go out every day and had no preview surface anywhere in the
 * app, so their wording was edited through a two-row textarea and read for the
 * first time by a guest.
 */

export interface PreviewStage {
  /** What this message is, in the owner's terms. */
  label: string;
  /** When it goes out, in the guest's terms. */
  when: string;
  email: { subject: string; html: string };
  /**
   * Null when this stage's channel column is email-only. Rendering a text that
   * is switched off would say the guest gets one, so the panel says why instead.
   */
  sms: { body: string; segments: number } | null;
  /**
   * Why this stage never reaches anyone, or null when it does.
   *
   * A stage can be perfectly renderable and still be unsendable: the review
   * request needs somewhere to send the guest, and `canRequestReview` refuses
   * without a Google review link. Showing it unmarked would promise a message
   * the restaurant does not send — on a page whose whole claim is that these
   * are the real ones.
   */
  blocked: string | null;
}

export interface AutomationPreview {
  stages: PreviewStage[];
  /** The sample guest's name, so the page can say whose messages these are. */
  name: string;
  restaurantName: string;
}

/** The stand-in guest. Named, because two of these messages greet by name. */
const SAMPLE_NAME = 'Sofia';

/**
 * Renders every message an automation sends, as a guest would receive it.
 *
 * Takes the campaign the caller already resolved rather than looking it up
 * again — `automationPageData` reads the same row one line earlier, and over
 * neon-http a second `findCampaign` is a second HTTP round trip on every page
 * load for a row already in hand.
 *
 * Still fetches the restaurant itself: `contactEmail` and `address` decide the
 * Reply-To and the CAN-SPAM footer, and `restaurantFromParams` does not select
 * them. `previewBroadcast` reaches for the row the same way and for the same
 * reason.
 *
 * Returns null only when the restaurant has vanished underneath the caller.
 */
export async function previewAutomation(
  restaurantId: string,
  type: AutomationType,
  found: AutomationCampaign,
  origin: string
): Promise<AutomationPreview | null> {
  const [rest] = await db.select().from(restaurant).where(eq(restaurant.id, restaurantId)).limit(1);
  if (!rest) return null;

  const unsubscribeUrl = `${origin}/unsubscribe?token=sample`;
  // The template's real promo code, not a stand-in: codes vary in length and
  // the SMS budget is measured against the one this campaign actually sends.
  const promoCode = found.promoCode;

  // Every offer in the set, which is what the welcome message and its reminder
  // hand the guest — the same shape the real send builds from, so a campaign
  // carrying three offers previews as three vouchers rather than as its first
  // (decisions.md §52).
  const offers = found.offers.map((o) => ({
    description: o.description,
    promoCode: o.promoCode
  }));

  // The email link is a readable placeholder; the text link is a real token.
  //
  // A text is assembled against a 160-septet budget, so the length of the URL
  // decides how much of the offer description survives. `/go/sample` is a
  // fraction of the length of a real tracked link, which would leave room the
  // send has to clamp and report a segment count no real message has.
  // /demo/messages carries the same split for the same reason.
  const emailOfferUrl = `${origin}/go/sample`;
  const smsOfferUrl = `${origin}/go/${generateOfferToken()}`;
  const smsReviewUrl = `${origin}/review/${generateOfferToken()}`;

  // The stage captions name the guest's act in the restaurant's own terms: a
  // counter restaurant's guests have no ordering link to use.
  const gift = redeemsInStore(parseRedemption(rest.redemption) ?? 'online')
    ? 'their gift'
    : 'their ordering link';

  const shared = {
    restaurantName: rest.name,
    name: SAMPLE_NAME,
    // The button's wording follows the restaurant's doors, exactly as the
    // real send's does.
    redemption: rest.redemption,
    unsubscribeUrl,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(origin, rest)
  };

  const withSms = (message: { body: string }) => ({
    body: message.body,
    segments: segments(message.body)
  });

  // The reminder is a stage of the issuing campaign rather than a campaign of
  // its own (decisions.md §6), and each page previews it exactly when
  // `stageFollows` says this automation sends one — a page that omitted it
  // would be hiding a message this automation really sends, and one that
  // showed it anyway would be promising a message the job never selects.
  const reminderStage = (offerEmail: Parameters<typeof reminderEmail>[0]): PreviewStage => ({
    label: 'Reminder',
    when: `A few days later, if ${gift} has not been used`,
    blocked: null,
    email: pick(reminderEmail(offerEmail)),
    sms: sendsSms(found.reminderChannels)
      ? withSms(
          reminderSms({
            restaurantName: rest.name,
            ...smsOfferText(offers),
            offerUrl: smsOfferUrl
          })
        )
      : null
  });

  if (type === 'birthday') {
    const texts = sendsSms(found.channels);
    return {
      name: SAMPLE_NAME,
      restaurantName: rest.name,
      stages: [
        {
          label: 'Birthday offer',
          when: "On the guest's birthday, in the morning",
          blocked: null,
          // The birthday present is one present, so this template takes the
          // single shape and reads the set's first offer — which is the one
          // the owner's page edits.
          email: pick(
            birthdayEmail({
              ...shared,
              offerDescription: found.description,
              promoCode,
              offerUrl: emailOfferUrl
            })
          ),
          sms: texts
            ? withSms(
                birthdaySms({
                  restaurantName: rest.name,
                  name: SAMPLE_NAME,
                  offerDescription: found.description,
                  promoCode,
                  offerUrl: smsOfferUrl
                })
              )
            : null
        },
        ...(stageFollows('reminder', type)
          ? [reminderStage({ ...shared, offers, offerUrl: emailOfferUrl })]
          : [])
      ]
    };
  }

  // Welcome carries three stages, on three switches: its own message follows
  // `channels`, the reminder `reminderChannels` and the review request
  // `reviewChannels` — and showing all three here is what makes each switch
  // mean something on screen.
  const texts = sendsSms(found.channels);
  const reviewTexts = sendsSms(found.reviewChannels);
  const offerEmail = { ...shared, offers, offerUrl: emailOfferUrl };

  return {
    name: SAMPLE_NAME,
    restaurantName: rest.name,
    stages: [
      {
        label: 'Welcome offer',
        when: 'The moment a guest joins your VIP list',
        blocked: null,
        email: pick(welcomeOfferEmail(offerEmail)),
        sms: texts
          ? withSms(
              welcomeOfferSms({
                restaurantName: rest.name,
                // One offer keeps its code in the text; a set is joined and the
                // codes left to the page, which is all a segment fits — the
                // same call the real send makes.
                ...smsOfferText(offers),
                offerUrl: smsOfferUrl
              })
            )
          : null
      },
      ...(stageFollows('reminder', type) ? [reminderStage(offerEmail)] : []),
      ...(stageFollows('review-request', type)
        ? [
            {
              label: 'Review request',
              when: `A day or two after they use ${gift}`,
              // `canRequestReview` refuses without somewhere to send the
              // guest, so for a restaurant with no review link this stage
              // renders but never sends — and its button would point at
              // nothing.
              blocked: rest.googleReviewUrl
                ? null
                : 'Not sent: this restaurant has no Google review link yet, so there is nowhere to send the guest.',
              email: pick(
                reviewRequestEmail({
                  restaurantName: rest.name,
                  name: SAMPLE_NAME,
                  // The email carries the raw Google URL, as the real send
                  // does; only the text uses the /review short link, which
                  // exists because a Google URL does not fit in a message
                  // with a budget.
                  reviewUrl: rest.googleReviewUrl ?? '',
                  unsubscribeUrl,
                  contactEmail: rest.contactEmail ?? undefined,
                  postalAddress: rest.address ?? undefined,
                  logoUrl: logoUrl(origin, rest)
                })
              ),
              sms: reviewTexts
                ? withSms(reviewRequestSms({ restaurantName: rest.name, reviewUrl: smsReviewUrl }))
                : null
            } satisfies PreviewStage
          ]
        : [])
    ]
  };
}

/** An `EmailMessage` minus the parts a preview pane has no use for. */
function pick(message: { subject: string; html: string }) {
  return { subject: message.subject, html: message.html };
}
