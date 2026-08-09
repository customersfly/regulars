import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';
import { generateOfferToken } from './codes';
import { birthdayEmail } from './email/templates/birthday';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { findCampaign, offerExpiry, type AutomationType } from './offers';
import { sendsSms } from './sending';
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
}

export interface AutomationPreview {
  stages: PreviewStage[];
  /** The sample guest's name, so the page can say whose messages these are. */
  firstName: string;
  restaurantName: string;
}

/** The stand-in guest. Named, because two of these messages greet by name. */
const SAMPLE_NAME = 'Sofia';

/**
 * Renders every message an automation sends, as a guest would receive it.
 *
 * Fetches the restaurant row itself rather than taking one from the caller:
 * `contactEmail` and `address` decide the Reply-To and the CAN-SPAM footer, and
 * `restaurantFromParams` does not select them. `previewBroadcast` reaches for
 * the row the same way and for the same reason.
 *
 * Returns null when the automation has no campaign row — a restaurant
 * provisioned before it existed has none until the admin form's self-heal runs,
 * and inventing one to preview would show something that cannot be sent.
 */
export async function previewAutomation(
  restaurantId: string,
  type: AutomationType,
  origin: string
): Promise<AutomationPreview | null> {
  const [found, rest] = await Promise.all([
    findCampaign(restaurantId, type),
    db.select().from(restaurant).where(eq(restaurant.id, restaurantId)).limit(1).then((r) => r[0])
  ]);
  if (!found || !rest) return null;

  const unsubscribeUrl = `${origin}/unsubscribe?token=sample`;
  const code = `${rest.codePrefix}-SAMPLE`;
  const expiresAt = offerExpiry(found.expiryDays, rest);

  // The email link is a readable placeholder; the text link is a real token.
  //
  // A text is assembled against a 160-septet budget, so the length of the URL
  // decides how much of the offer description survives. `/offer/sample` is
  // roughly half the length of a real offer link, which would leave room the
  // send has to clamp and report a segment count no real message has.
  // /demo/messages carries the same split for the same reason.
  const emailOfferUrl = `${origin}/offer/sample`;
  const smsOfferUrl = `${origin}/offer/${generateOfferToken()}`;
  const smsReviewUrl = `${origin}/review/${generateOfferToken()}`;

  const shared = {
    restaurantName: rest.name,
    firstName: SAMPLE_NAME,
    offerDescription: found.description,
    timeZone: rest.timezone,
    expiresAt,
    unsubscribeUrl,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined
  };

  const withSms = (message: { body: string }) => ({
    body: message.body,
    segments: segments(message.body)
  });

  if (type === 'birthday') {
    const texts = sendsSms(found.channels);
    return {
      firstName: SAMPLE_NAME,
      restaurantName: rest.name,
      stages: [
        {
          label: 'Birthday offer',
          when: "On the guest's birthday, in the morning",
          email: pick(birthdayEmail({ ...shared, offerCode: code, offerUrl: emailOfferUrl })),
          sms: texts
            ? withSms(
                birthdaySms({
                  restaurantName: rest.name,
                  firstName: SAMPLE_NAME,
                  offerDescription: found.description,
                  code,
                  offerUrl: smsOfferUrl
                })
              )
            : null
        }
      ]
    };
  }

  // Welcome carries three stages, on two switches. The reminder and the review
  // request are stages of this same campaign rather than campaigns of their own
  // (decisions.md §6), which is why they follow `sequenceChannels` and not
  // `channels` — and why showing all three here is what makes that second
  // switch mean something on screen.
  const texts = sendsSms(found.channels);
  const sequenceTexts = sendsSms(found.sequenceChannels);
  const offerEmail = { ...shared, code, offerUrl: emailOfferUrl };

  return {
    firstName: SAMPLE_NAME,
    restaurantName: rest.name,
    stages: [
      {
        label: 'Welcome offer',
        when: 'The moment a guest joins your VIP list',
        email: pick(welcomeOfferEmail(offerEmail)),
        sms: texts
          ? withSms(
              welcomeOfferSms({
                restaurantName: rest.name,
                offerDescription: found.description,
                code,
                offerUrl: smsOfferUrl
              })
            )
          : null
      },
      {
        label: 'Reminder',
        when: 'A few days later, if the offer has not been used',
        email: pick(reminderEmail(offerEmail)),
        sms: sequenceTexts
          ? withSms(
              reminderSms({
                restaurantName: rest.name,
                offerDescription: found.description,
                code,
                offerUrl: smsOfferUrl
              })
            )
          : null
      },
      {
        label: 'Review request',
        when: 'The day after the guest redeems',
        email: pick(
          reviewRequestEmail({
            restaurantName: rest.name,
            firstName: SAMPLE_NAME,
            // The email carries the raw Google URL, as the real send does; only
            // the text uses the /review short link, which exists because a
            // Google URL does not fit in a message with a budget.
            reviewUrl: rest.googleReviewUrl ?? '',
            unsubscribeUrl,
            contactEmail: rest.contactEmail ?? undefined,
            postalAddress: rest.address ?? undefined
          })
        ),
        sms: sequenceTexts
          ? withSms(reviewRequestSms({ restaurantName: rest.name, reviewUrl: smsReviewUrl }))
          : null
      }
    ]
  };
}

/** An `EmailMessage` minus the parts a preview pane has no use for. */
function pick(message: { subject: string; html: string }) {
  return { subject: message.subject, html: message.html };
}
