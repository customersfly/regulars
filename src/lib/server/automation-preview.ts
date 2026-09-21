import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { campaign, restaurant } from './db/schema';
import { generateOfferToken } from './codes';
import { birthdayEmail } from './email/templates/birthday';
import { referralInviteEmail } from './email/templates/referral-invite';
import { referralRewardEmail } from './email/templates/referral-reward';
import { reminderEmail } from './email/templates/reminder';
import { reviewRequestEmail } from './email/templates/review-request';
import { welcomeOfferEmail } from './email/templates/welcome-offer';
import { logoUrl } from './logos';
import { smsOfferText } from '$lib/offer-text';
import { parseRedemption, redeemsInStore } from '$lib/redemption';
import type { AutomationCampaign, AutomationType } from './offers';
import { REFERRAL_DEFAULTS, referralUrl } from './referrals';
import { sendsSms } from './sending';
// The stage list is derived from the sender's policy, never listed by hand.
import { stageFollows } from './sequence';
import { birthdaySms } from './sms/templates/birthday';
import { referralInviteSms } from './sms/templates/referral-invite';
import { referralRewardSms } from './sms/templates/referral-reward';
import { reminderSms } from './sms/templates/reminder';
import { reviewRequestSms } from './sms/templates/review-request';
import { welcomeOfferSms } from './sms/templates/welcome-offer';
import { segments } from '$lib/sms';

/**
 * What an automation actually sends, rendered for the owner. Every preview
 * comes out of the same template function the real send calls, so there is no
 * second rendering path to drift.
 */

export interface PreviewStage {
  /** What this message is, in the owner's terms. */
  label: string;
  /** When it goes out, in the guest's terms. */
  when: string;
  email: { subject: string; html: string };
  /** Null when this stage's channel column is email-only, so the panel says why instead. */
  sms: { body: string; segments: number } | null;
  /** Why this stage never reaches anyone, or null when it does. */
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

/** The stand-in friend the reward names, and a code the length of a real one. */
const SAMPLE_FRIEND = 'Marco';
const SAMPLE_CODE = 'a1b2c3d4e5f6';

/** Whether this restaurant's referral programme is switched on, which moves the welcome's review request. */
async function referralActive(restaurantId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: campaign.status })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'referral')))
    .limit(1);
  return row?.status === 'active';
}

/**
 * Renders every message an automation sends, as a guest would receive it.
 * Takes the campaign the caller already resolved (a second lookup is a second
 * HTTP round trip over neon-http) but fetches the restaurant itself, for the
 * columns `restaurantFromParams` does not select. Null only when the
 * restaurant has vanished.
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
  // The real promo code, not a stand-in: the SMS budget is measured against it.
  const promoCode = found.promoCode;

  const offers = found.offers.map((o) => ({
    description: o.description,
    promoCode: o.promoCode
  }));

  // The email link is a readable placeholder; the text link is a real-length
  // token, or the segment count would be one no real message has.
  const emailOfferUrl = `${origin}/go/sample`;
  const smsOfferUrl = `${origin}/go/${generateOfferToken()}`;
  const smsReviewUrl = `${origin}/review/${generateOfferToken()}`;

  const gift = redeemsInStore(parseRedemption(rest.redemption) ?? 'online')
    ? 'their gift'
    : 'their ordering link';

  const shared = {
    restaurantName: rest.name,
    name: SAMPLE_NAME,
    redemption: rest.redemption,
    unsubscribeUrl,
    contactEmail: rest.contactEmail ?? undefined,
    postalAddress: rest.address ?? undefined,
    logoUrl: logoUrl(origin, rest),
    accent: rest.accent
  };

  const withSms = (message: { body: string }) => ({
    body: message.body,
    segments: segments(message.body)
  });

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
          // The birthday template takes the single shape and reads the set's first offer.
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

  if (type === 'referral') {
    const texts = sendsSms(found.channels);
    const cap = found.rewardCap ?? REFERRAL_DEFAULTS.cap;
    const link = referralUrl(origin, SAMPLE_CODE);
    return {
      name: SAMPLE_NAME,
      restaurantName: rest.name,
      stages: [
        {
          label: 'Referral invite',
          when: `A day or two after a guest who joined at your restaurant uses ${gift}`,
          blocked: null,
          email: pick(
            referralInviteEmail({ ...shared, referralUrl: link, reward: found.description, cap })
          ),
          sms: texts
            ? withSms(
                referralInviteSms({
                  restaurantName: rest.name,
                  reward: found.description,
                  referralUrl: link
                })
              )
            : null
        },
        {
          label: 'Referral reward',
          when: `Within the hour after a friend they invited uses ${gift}`,
          blocked: null,
          email: pick(
            referralRewardEmail({
              ...shared,
              friendName: SAMPLE_FRIEND,
              offerDescription: found.description,
              promoCode,
              offerUrl: emailOfferUrl
            })
          ),
          sms: texts
            ? withSms(
                referralRewardSms({
                  restaurantName: rest.name,
                  friendName: SAMPLE_FRIEND,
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

  const texts = sendsSms(found.channels);
  const reviewTexts = sendsSms(found.reviewChannels);
  const offerEmail = { ...shared, offers, offerUrl: emailOfferUrl };
  // With the programme on, a guest who joined at the restaurant is invited to
  // refer in this slot and asked for a review a week on.
  const invitesFirst = await referralActive(restaurantId);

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
              when: invitesFirst
                ? `About a week after they use ${gift}, once the referral invite has gone. A day or two after for guests who joined through a partner code`
                : `A day or two after they use ${gift}`,
              // `canRequestReview` refuses without a review link: this stage renders but never sends.
              blocked: rest.googleReviewUrl
                ? null
                : 'Not sent: this restaurant has no Google review link yet, so there is nowhere to send the guest.',
              email: pick(
                reviewRequestEmail({
                  restaurantName: rest.name,
                  name: SAMPLE_NAME,
                  // The email carries the raw Google URL; only the text uses the /review short link.
                  reviewUrl: rest.googleReviewUrl ?? '',
                  unsubscribeUrl,
                  contactEmail: rest.contactEmail ?? undefined,
                  postalAddress: rest.address ?? undefined,
                  logoUrl: logoUrl(origin, rest),
                  accent: rest.accent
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
