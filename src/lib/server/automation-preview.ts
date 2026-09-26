import { eq } from 'drizzle-orm';
import { db } from './db';
import { restaurant } from './db/schema';
import { generateOfferToken } from './codes';
import { compose, type Message } from './messages';
import { redeemsInStore, modeOf } from '$lib/redemption';
import type { AutomationCampaign, AutomationType } from './automations';
import { REFERRAL_DEFAULTS } from './referrals';
import { sendsSms } from './sending';
// The stage list is derived from the sender's policy, never listed by hand.
import { stageFollows } from './stages';
import { segments } from '$lib/sms';

/**
 * What an automation actually sends, rendered for the owner. Every preview is
 * composed by `messages.ts`, as the real send is, so there is no second
 * rendering path to drift.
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
  restaurantName: string;
}

/** The stand-in guest. Named, because two of these messages greet by name. */
const SAMPLE_NAME = 'Sofia';

/** The stand-in friend the reward names, and a code the length of a real one. */
const SAMPLE_FRIEND = 'Marco';
const SAMPLE_CODE = 'a1b2c3d4e5f6';

/**
 * Renders every message an automation sends, as a guest would receive it: its
 * own messages, then each follow-up stage that follows it. Takes the campaign
 * the caller already resolved (a second lookup is a second HTTP round trip
 * over neon-http) but fetches the restaurant itself, for the columns
 * `restaurantFromParams` does not select. Null only when the restaurant has vanished.
 */
export async function previewAutomation(
  restaurantId: string,
  type: AutomationType,
  found: AutomationCampaign,
  origin: string
): Promise<AutomationPreview | null> {
  const [rest] = await db.select().from(restaurant).where(eq(restaurant.id, restaurantId)).limit(1);
  if (!rest) return null;

  // A real-length token, not a word: the text is measured against its link,
  // and a short stand-in would report a segment count no real message has.
  const offer = { token: generateOfferToken() };
  const guest = { name: SAMPLE_NAME, unsubscribeToken: 'sample' };
  const gifts = found.offers.map((o) => ({ description: o.description, promoCode: o.promoCode }));
  // The real promo code, not a stand-in: the SMS budget is measured against it.
  const gift = { description: found.description, promoCode: found.promoCode };
  const ownTexts = sendsSms(found.channels);

  const gifted = redeemsInStore(modeOf(rest.redemption)) ? 'their gift' : 'their ordering link';

  /** One stage, rendered by the catalogue the real send composes through. */
  const stage = (
    label: string,
    when: string,
    message: Message,
    texts: boolean,
    blocked: string | null = null
  ): PreviewStage => {
    const composed = compose(message, rest, guest, origin);
    const { subject, html } = composed.email();
    const sms = texts ? composed.sms() : null;
    return {
      label,
      when,
      blocked,
      email: { subject, html },
      sms: sms ? { body: sms.body, segments: segments(sms.body) } : null
    };
  };

  const own: Record<AutomationType, () => PreviewStage[]> = {
    welcome: () => [
      stage(
        'Welcome offer',
        'The moment a guest joins your VIP list',
        { type: 'welcome', offer, gifts },
        ownTexts
      )
    ],
    birthday: () => [
      stage(
        'Birthday offer',
        "On the guest's birthday, in the morning",
        // The birthday sends the set's first offer.
        { type: 'birthday', offer, gift },
        ownTexts
      )
    ],
    referral: () => [
      stage(
        'Referral invite',
        `About an hour after a guest who joined at your restaurant uses ${gifted}, in the daytime`,
        {
          type: 'referral-invite',
          referralCode: SAMPLE_CODE,
          reward: found.description,
          cap: found.rewardCap ?? REFERRAL_DEFAULTS.cap
        },
        ownTexts
      ),
      stage(
        'Referral reward',
        `Within the hour after a friend they invited uses ${gifted}`,
        { type: 'referral-reward', offer, gift, friendName: SAMPLE_FRIEND },
        ownTexts
      )
    ]
  };

  const reminder = () =>
    stage(
      'Reminder',
      `A few days later, if ${gifted} has not been used`,
      { type: 'reminder', offer, gifts },
      sendsSms(found.reminderChannels)
    );

  const review = () =>
    stage(
      'Review request',
      `A day or two after they use ${gifted}`,
      { type: 'review-request', offer },
      sendsSms(found.reviewChannels),
      // `canRequestReview` refuses without a review link: this stage renders but never sends.
      rest.googleReviewUrl
        ? null
        : 'Not sent: this restaurant has no Google review link yet, so there is nowhere to send the guest.'
    );

  return {
    restaurantName: rest.name,
    stages: [
      ...own[type](),
      ...(stageFollows('reminder', type) ? [reminder()] : []),
      ...(stageFollows('review-request', type) ? [review()] : [])
    ]
  };
}
