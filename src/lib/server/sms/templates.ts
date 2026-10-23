import { firstName } from '#lib/guest-name.js';
import { offerUrl } from '#lib/guest-links.js';
import {
  brandLead,
  clamp,
  clampBrand,
  gsm7,
  MIN_DESCRIPTION,
  segments,
  septets,
  SMS_LIMIT,
  smsTail
} from '#lib/sms.js';
import type { SmsMessage } from './twilio';

/**
 * Every guest text, each assembled against one GSM-7 segment: the restaurant's
 * name leads (one shared number sends for every restaurant, so it is the only
 * sender identification), and the tail (code, link, STOP) is never trimmed.
 * What sits between gives way in steps, longest first, because a link on a
 * longer origin costs septets. Composed through `compose` in messages.ts.
 */

/** What every text carrying an offer is built from. */
export interface OfferSmsData {
  restaurantName: string;
  offerDescription: string;
  /** The literal ordering-site promo code, when the offer has one. */
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
}

/**
 * A text's parts in order, a space apart, leaving out any that gave way
 * (empty). Warns past one segment, in production too: every extra one is billed.
 */
function textMessage(label: string, parts: string[]): SmsMessage {
  const body = parts.filter(Boolean).join(' ');
  const count = segments(body);
  if (count > 1) console.warn(`sms: ${label} is ${count} segments (${septets(body)} septets)`);
  return { body };
}

/** The septets left between `lead` and `tail`, less the separating spaces. */
const roomBetween = (lead: string, tail: string, spaces = 2) =>
  SMS_LIMIT - septets(lead) - septets(tail) - spaces;

/** The description clamped into `room`, or nothing when a fragment would read as a glitch. */
const described = (description: string, room: number) =>
  room >= MIN_DESCRIPTION ? clamp(gsm7(description), room) : '';

/** The welcome: " VIP" is the first thing to give up, then the description. */
export function welcomeOfferSms(data: OfferSmsData): SmsMessage {
  const brand = clampBrand(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  const withVip = `${brand} VIP:`;
  const lead = septets(`${withVip} ${tail}`) <= SMS_LIMIT ? withVip : `${brand}:`;

  // One septet more is kept back for the full stop.
  const trimmed = described(data.offerDescription, roomBetween(lead, tail) - 1);
  const description = trimmed && !/[.!?]$/.test(trimmed) ? `${trimmed}.` : trimmed;

  return textMessage('welcome offer', [lead, description, tail]);
}

/** The reminder: the description gives way first, then the nudge itself. */
export function reminderSms(data: OfferSmsData): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  let room = roomBetween(lead, tail, 1);
  const nudge = 'Your gift is still waiting.';
  const withNudge = room >= septets(nudge) + 1 ? nudge : '';
  if (withNudge) room -= septets(withNudge) + 1;

  return textMessage('reminder', [
    lead,
    withNudge,
    described(data.offerDescription, room - 1),
    tail
  ]);
}

/**
 * The birthday: the one automated text that uses the guest's first name, since
 * "Happy birthday, Nadia" is the message. It is still the first thing to go:
 * a wish without a name beats a second segment.
 */
export function birthdaySms(data: OfferSmsData & { name: string }): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  const named = `Happy birthday, ${clamp(gsm7(firstName(data.name)), 16)}!`;
  const greeting = septets(`${lead} ${named} ${tail}`) <= SMS_LIMIT ? named : 'Happy birthday!';
  const room = SMS_LIMIT - septets(`${lead} ${greeting} ${tail}`) - 1;

  return textMessage('birthday', [lead, greeting, described(data.offerDescription, room), tail]);
}

/**
 * The review request. `reviewUrl` is the `/review/{token}` short link, never
 * the raw Google URL (routinely over ninety characters). Carrying no code is
 * what leaves room for a sentence.
 */
export function reviewRequestSms(data: { restaurantName: string; reviewUrl: string }): SmsMessage {
  const asks = [
    'Thanks for coming in! Would you leave us a quick review?',
    'Thanks for coming in! Leave us a review?',
    'Leave us a review?'
  ];
  return textMessage('review request', fitAsk(data.restaurantName, data.reviewUrl, asks));
}

/** A reward longer than this is a sentence, and the ask already is one. */
const REWARD_MAX = 24;

/** The referral invite. `reward` is the owner's wording; the promise is spent when affordable. */
export function referralInviteSms(data: {
  restaurantName: string;
  reward: string;
  /** The guest's `/r/{code}` link. */
  referralUrl: string;
}): SmsMessage {
  const reward = clamp(gsm7(data.reward), REWARD_MAX);
  const asks = [
    `Share your link. When a friend uses their welcome gift, you get ${reward}:`,
    `When a friend you invite uses their gift, you get ${reward}:`,
    'Share your link with a friend and earn a reward:',
    'Refer a friend:'
  ];
  return textMessage('referral invite', fitAsk(data.restaurantName, data.referralUrl, asks));
}

/**
 * The lead, the longest ask that fits, and the link with STOP. The shortest is
 * used even when it does not fit; `textMessage`'s warning is how that gets noticed.
 */
function fitAsk(restaurantName: string, url: string, asks: string[]): string[] {
  const lead = brandLead(restaurantName);
  const tail = smsTail(url);
  const room = roomBetween(lead, tail);
  const ask = asks.find((a) => septets(a) <= room) ?? asks[asks.length - 1];
  return [lead, ask, tail];
}

/**
 * The referral reward. The friend's first name is the message, as the guest's
 * is the birthday's, and like there it goes first when there is no room. An
 * empty `friendName` (the friend left the list) reads as "A friend".
 */
export function referralRewardSms(data: OfferSmsData & { friendName: string }): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);
  const friend = clamp(gsm7(firstName(data.friendName)), 16);

  // Each leaves the description its minimum, or the next is tried.
  const greetings = [
    friend ? `${friend} used their gift. Your thank-you:` : '',
    'A friend used their gift. Thank you:',
    'Your referral reward:'
  ].filter(Boolean);
  const roomAfter = (g: string) => SMS_LIMIT - septets(`${lead} ${g} ${tail}`) - 1;
  const greeting =
    greetings.find((g) => roomAfter(g) >= MIN_DESCRIPTION) ?? greetings[greetings.length - 1];

  return textMessage('referral reward', [
    lead,
    greeting,
    described(data.offerDescription, roomAfter(greeting)),
    tail
  ]);
}

/**
 * How many septets the owner's broadcast text may use, with this same
 * arithmetic, so the composer's promise is exact. The offer arm measures a
 * representative token: `generateToken` is always 32 characters.
 */
export function smsBodyBudget(opts: {
  restaurantName: string;
  origin: string;
  hasOffer: boolean;
  /** The selected template's promo code, when it has one. */
  promoCode?: string | null;
}): number {
  const tail = opts.hasOffer
    ? smsTail(offerUrl(opts.origin, 'x'.repeat(32)), opts.promoCode)
    : smsTail();
  return roomBetween(brandLead(opts.restaurantName), tail);
}

/**
 * A broadcast's text: the owner's own short copy, never the email body cut
 * down, with the offer's code and link on an offer drop and STOP either way.
 * Clamped as a last resort: the budget can move under a saved draft.
 */
export function broadcastSms(data: {
  restaurantName: string;
  body: string;
  offer?: { promoCode: string | null; url: string };
}): SmsMessage {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offer?.url, data.offer?.promoCode);
  const body = clamp(gsm7(data.body), Math.max(roomBetween(lead, tail), 0));
  return textMessage('broadcast', [lead, body, tail]);
}
