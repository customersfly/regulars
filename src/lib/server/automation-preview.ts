import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';
import { generateOfferToken } from './codes';
import { birthdayEmail } from './email/templates/birthday';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { logoUrl } from './logos';
import { offerExpiry, type AutomationCampaign, type AutomationType } from './offers';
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
  firstName: string;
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
  const [rest] = await db
    .select()
    .from(restaurant)
    .where(eq(restaurant.id, restaurantId))
    .limit(1);
  if (!rest) return null;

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
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(origin, rest.logoKey)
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
    when: 'A few days later, if the offer has not been used',
    blocked: null,
    email: pick(reminderEmail(offerEmail)),
    sms: sendsSms(found.reminderChannels)
      ? withSms(
          reminderSms({
            restaurantName: rest.name,
            offerDescription: found.description,
            code,
            offerUrl: smsOfferUrl
          })
        )
      : null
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
          blocked: null,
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
        },
        ...(stageFollows('reminder', type)
          ? [reminderStage({ ...shared, code, offerUrl: emailOfferUrl })]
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
  const offerEmail = { ...shared, code, offerUrl: emailOfferUrl };

  return {
    firstName: SAMPLE_NAME,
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
                offerDescription: found.description,
                code,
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
              when: 'The moment their offer is redeemed',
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
                  firstName: SAMPLE_NAME,
                  // The email carries the raw Google URL, as the real send
                  // does; only the text uses the /review short link, which
                  // exists because a Google URL does not fit in a message
                  // with a budget.
                  reviewUrl: rest.googleReviewUrl ?? '',
                  unsubscribeUrl,
                  contactEmail: rest.contactEmail ?? undefined,
                  postalAddress: rest.address ?? undefined,
                  logoUrl: logoUrl(origin, rest.logoKey)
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
