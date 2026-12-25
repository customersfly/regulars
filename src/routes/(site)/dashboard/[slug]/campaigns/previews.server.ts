import { REWARD_LOOKBACK_DAYS, STAGE_TIMING, type StageKind } from '#lib/stages.js';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import type { Automation, AutomationState } from '#lib/server/automations.js';
import { BIRTHDAY_SEND_HOUR } from '#lib/server/birthdays.js';
import { generateToken } from '#lib/server/codes.js';
import type { Channels, MessageKind, Restaurant } from '#lib/server/db/schema.js';
import {
  DEFAULT_REWARD_CAP,
  previewMessage,
  type Gift,
  type GuestMessage,
  type Preview,
} from '#lib/server/messages.js';
import type { ChannelColumn } from '#lib/server/stages.js';

/**
 * Every message the campaign screens preview, composed by the send's own code (`compose`
 * through `previewMessage`) for the sample guest. Timings are worded from `STAGE_TIMING`, the
 * numbers the hourly job selects by, so the page cannot promise a time the job does not keep.
 */

export interface StagePreview extends Preview {
  kind: MessageKind;
  label: string;
  /** When it goes out, in the owner's terms. */
  when: string;
  /** The text switch it answers to. */
  column: ChannelColumn;
  /** Why it reaches nobody, or null. */
  blocked: string | null;
}

const hour = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

/** "1 hour", "4 days". */
function span(ms: number): string {
  const days = ms / 86_400_000;
  if (Number.isInteger(days)) return days === 1 ? '1 day' : `${days} days`;
  const hours = ms / 3_600_000;
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

/** A follow-up's window as a sentence: when it opens, and when it is given up on. */
export function stageWhen(kind: StageKind, clock: string): string {
  const t = STAGE_TIMING[kind];
  const hours = t.hours
    ? `, between ${hour(t.hours.from)} and ${hour(t.hours.to)} restaurant time`
    : '';
  const closes = span(t.closes);
  const have = closes.startsWith('1 ') ? 'has' : 'have';
  return `${span(t.opens)} after ${clock}${hours}. Not sent once ${closes} ${have} passed.`;
}

const asGift = (g: Gift): Gift => ({
  description: g.description,
  promoCode: g.promoCode,
  orderingUrl: g.orderingUrl,
});

/** Each message an automation sends, its own first, then the follow-ups that track its offers. */
export function automationPreviews(
  r: Restaurant,
  a: AutomationState,
  origin: string,
): StagePreview[] {
  const token = generateToken();
  const gifts = a.gifts.map(asGift);
  // A single-gift set sends its first live gift.
  const gift = gifts[0] ?? { description: '', promoCode: null };
  const stage = (
    label: string,
    when: string,
    message: GuestMessage,
    column: ChannelColumn,
    channels: Channels,
    blocked: string | null = null,
  ): StagePreview => ({
    kind: message.kind,
    label,
    when,
    column,
    blocked,
    ...previewMessage(message, r, origin, { texts: sendsSms(channels) }),
  });

  const own: Record<Automation, () => StagePreview[]> = {
    welcome: () => [
      stage(
        'Welcome offer',
        'The moment a guest joins your VIP list.',
        { kind: 'welcome', token, gifts },
        'channels',
        a.channels,
      ),
    ],
    birthday: () => [
      stage(
        'Birthday offer',
        `On the guest’s birthday, from ${hour(BIRTHDAY_SEND_HOUR)} restaurant time. Once a year.`,
        { kind: 'birthday', token, gift },
        'channels',
        a.channels,
      ),
    ],
    referral: () => [
      stage(
        'Invite',
        stageWhen(
          'referral-invite',
          'a guest who joined at your restaurant first uses their welcome gift',
        ),
        {
          kind: 'referral-invite',
          referralCode: 'a1b2c3d4e5f6',
          reward: gift.description,
          cap: a.rewardCap ?? DEFAULT_REWARD_CAP,
        },
        'channels',
        a.channels,
      ),
      stage(
        'Reward',
        `On the next hourly run after a friend they invited first uses their welcome gift, up to ${REWARD_LOOKBACK_DAYS} days later.`,
        { kind: 'referral-reward', token, gift, friendName: 'Marco' },
        'channels',
        a.channels,
      ),
    ],
  };

  const follows: StagePreview[] = [];
  if (a.reminderChannels) {
    follows.push(
      stage(
        'Reminder',
        stageWhen('reminder', 'the offer goes out, if it is still unused'),
        { kind: 'reminder', token, gifts },
        'reminderChannels',
        a.reminderChannels,
      ),
    );
  }
  if (a.reviewChannels) {
    follows.push(
      stage(
        'Review request',
        stageWhen('review-request', 'a guest first uses their welcome gift'),
        { kind: 'review-request', token },
        'reviewChannels',
        a.reviewChannels,
        r.googleReviewUrl
          ? null
          : 'Not sent: there is no Google review link for your restaurant yet, so there is nowhere to send the guest. Ask your operator to add one.',
      ),
    );
  }
  return [...own[a.type](), ...follows];
}

/** A one-off campaign as a guest would get it, from what the composer holds now. */
export function broadcastPreview(
  r: Restaurant,
  copy: { channels: Channels; subject: string; body: string; smsBody: string },
  gift: Gift | null,
  origin: string,
): { email: Preview['email'] | null; sms: Preview['sms'] } {
  const preview = previewMessage(
    {
      kind: 'broadcast',
      copy: { subject: copy.subject, body: copy.body, smsBody: copy.smsBody },
      offer: gift ? { token: generateToken(), gift: asGift(gift) } : null,
    },
    r,
    origin,
    { texts: sendsSms(copy.channels) },
  );
  return { email: sendsEmail(copy.channels) ? preview.email : null, sms: preview.sms };
}
