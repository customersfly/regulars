import { firstName } from '#lib/guest-name.js';
import { offerUrl } from '#lib/guest-links.js';
import {
  brandLead,
  clamp,
  clampBrand,
  dropped,
  gsm7,
  MIN_DESCRIPTION,
  segments,
  septets,
  SMS_LIMIT,
  smsTail,
} from '#lib/sms.js';

/**
 * Every guest text, each fitted to one GSM-7 segment: the restaurant's name leads and the tail
 * (code, link, STOP) is never trimmed. What sits between gives way in steps, and a description
 * that has to shorten does so through `asSentence`, so no text stops mid-phrase. The owner's
 * broadcast copy is the exception: it is sent whole (see `broadcastSms`).
 */

/** What every text carrying an offer is built from. */
interface OfferSmsData {
  restaurantName: string;
  offerDescription: string;
  promoCode: string | null;
  /** The tracked /go/{token} link. */
  offerUrl: string;
}

/** The parts in order, a space apart, minus any that gave way. Warns past one segment: each is billed. */
function textMessage(label: string, parts: string[]): string {
  const body = parts.filter(Boolean).join(' ');
  const count = segments(body);
  if (count > 1) console.warn(`sms: ${label} is ${count} segments (${septets(body)} septets)`);
  return body;
}

/** The septets left between `lead` and `tail`, less the separating spaces. */
const roomBetween = (lead: string, tail: string, spaces = 2) =>
  SMS_LIMIT - septets(lead) - septets(tail) - spaces;

/** Words a shortened description must not end on: they promise more than is left. */
const DANGLING = new Set(
  (
    'a an the and or but nor of to for with without on in at by from into off as per plus ' +
    'your our their his her its my any every each some this that these those including when if until'
  ).split(' '),
);

/** Ends a fragment cleanly: no trailing separator, then a full stop unless it has its own. */
function closed(text: string): string {
  const bare = text.replace(/[\s,;:&+(-]+$/, '');
  return /[.!?]$/.test(bare) ? bare : `${bare}.`;
}

const dangles = (word: string) => DANGLING.has(word.toLowerCase().replace(/[^a-z]/g, ''));

/**
 * A description fitted to `room` septets as a sentence of its own, full stop included: whole
 * when it fits; otherwise cut at a word boundary and shed of the words that would leave it
 * hanging ("your", "with"). Nothing when what is left would read as a glitch.
 */
function asSentence(description: string, room: number): string {
  const whole = gsm7(description).trim();
  if (!whole) return '';
  if (septets(closed(whole)) <= room) return closed(whole);
  const words = whole.split(/\s+/);
  while (words.length && septets(closed(words.join(' '))) > room) words.pop();
  while (words.length && dangles(words[words.length - 1])) words.pop();
  const cut = closed(words.join(' '));
  return septets(cut) > MIN_DESCRIPTION ? cut : '';
}

/** The welcome: " VIP" is the first thing to give up, then the description. */
export function welcomeOfferSms(data: OfferSmsData): string {
  const brand = clampBrand(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  const withVip = `${brand} VIP:`;
  const lead = septets(`${withVip} ${tail}`) <= SMS_LIMIT ? withVip : `${brand}:`;

  return textMessage('welcome offer', [
    lead,
    asSentence(data.offerDescription, roomBetween(lead, tail)),
    tail,
  ]);
}

/** The reminder: the description gives way first, then the nudge itself. */
export function reminderSms(data: OfferSmsData): string {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  let room = roomBetween(lead, tail, 1);
  const nudge = 'Your gift is still waiting.';
  const withNudge = room >= septets(nudge) + 1 ? nudge : '';
  if (withNudge) room -= septets(withNudge) + 1;

  return textMessage('reminder', [
    lead,
    withNudge,
    asSentence(data.offerDescription, room - 1),
    tail,
  ]);
}

/** A first name as a text can carry it, or nothing when folding would lose any of its letters. */
function greetingName(name: string): string {
  const first = firstName(name);
  return /\p{L}/u.test(dropped(first)) ? '' : clamp(gsm7(first), 16);
}

/**
 * The birthday: the one automated text that uses the guest's first name, since "Happy
 * birthday, Nadia" is the message. It is still the first thing to go: a wish without a name
 * beats a second segment, or a name with letters missing.
 */
export function birthdaySms(data: OfferSmsData & { name: string }): string {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);

  const name = greetingName(data.name);
  const named = `Happy birthday, ${name}.`;
  const fits = septets(`${lead} ${named} ${tail}`) <= SMS_LIMIT;
  const greeting = name && fits ? named : 'Happy birthday.';
  const room = SMS_LIMIT - septets(`${lead} ${greeting} ${tail}`) - 1;

  return textMessage('birthday', [lead, greeting, asSentence(data.offerDescription, room), tail]);
}

/**
 * The review request. `reviewUrl` is the `/review/{token}` short link, never the raw Google URL
 * (routinely over ninety characters). Carrying no code leaves room for a sentence.
 */
export function reviewRequestSms(data: { restaurantName: string; reviewUrl: string }): string {
  const asks = [
    'Thanks for coming in. Would you leave us a quick review?',
    'Thanks for coming in. Would you leave us a review?',
    'Would you leave us a review?',
    'Leave us a review?',
  ];
  return textMessage('review request', fitAsk(data.restaurantName, data.reviewUrl, asks));
}

/** A reward longer than this is a sentence, and the ask already is one. */
const REWARD_MAX = 24;

/**
 * The referral invite. `reward` is the owner's wording, quoted whole when it is short and the
 * room allows, never cut: a clipped reward would promise something else.
 */
export function referralInviteSms(data: {
  restaurantName: string;
  reward: string;
  /** The guest's `/r/{code}` link. */
  referralUrl: string;
}): string {
  const reward = gsm7(data.reward)
    .trim()
    .replace(/[\s.,;:!]+$/, '');
  const quoted = reward && septets(reward) <= REWARD_MAX;
  const asks = [
    ...(quoted
      ? [
          `Share your link. When a friend uses their welcome gift, you get ${reward}:`,
          `When a friend you invite uses their gift, you get ${reward}:`,
        ]
      : []),
    'Share your link with a friend and earn a reward:',
    'Refer a friend:',
  ];
  return textMessage('referral invite', fitAsk(data.restaurantName, data.referralUrl, asks));
}

/** The lead, the longest ask that fits, and the link with STOP. The shortest when none fits. */
function fitAsk(restaurantName: string, url: string, asks: string[]): string[] {
  const lead = brandLead(restaurantName);
  const tail = smsTail(url);
  const room = roomBetween(lead, tail);
  const ask = asks.find((a) => septets(a) <= room) ?? asks[asks.length - 1];
  return [lead, ask, tail];
}

/**
 * The referral reward. The friend's first name is the message, and like the birthday's it
 * goes first when there is no room. An empty `friendName` (the friend left), or one a text
 * cannot carry, reads "A friend".
 */
export function referralRewardSms(data: OfferSmsData & { friendName: string }): string {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offerUrl, data.promoCode);
  const friend = greetingName(data.friendName);

  // Each leaves the description its minimum, or the next is tried.
  const greetings = [
    friend ? `${friend} used their gift. Your thank-you:` : '',
    'A friend used their gift. Thank you:',
    'Your referral reward:',
  ].filter(Boolean);
  const roomAfter = (g: string) => SMS_LIMIT - septets(`${lead} ${g} ${tail}`) - 1;
  const greeting =
    greetings.find((g) => roomAfter(g) >= MIN_DESCRIPTION) ?? greetings[greetings.length - 1];

  return textMessage('referral reward', [
    lead,
    greeting,
    asSentence(data.offerDescription, roomAfter(greeting)),
    tail,
  ]);
}

/**
 * How many septets the owner's broadcast text may use, by the same arithmetic, so the
 * composer's promise is exact. The offer arm measures a representative 32-character token.
 */
export function smsBodyBudget(opts: {
  restaurantName: string;
  origin: string;
  hasOffer: boolean;
  promoCode?: string | null;
}): number {
  const tail = opts.hasOffer
    ? smsTail(offerUrl(opts.origin, 'x'.repeat(32)), opts.promoCode)
    : smsTail();
  return roomBetween(brandLead(opts.restaurantName), tail);
}

/**
 * A broadcast's text: the owner's own short copy, never the email cut down, with the offer's
 * code and link on an offer drop and STOP either way. The owner's words are sent whole, never
 * cut: the composer refuses a draft past `smsBodyBudget`, and when the budget moves under a
 * saved draft (a renamed restaurant, a longer code) the text runs to a second segment, which
 * the preview's count shows the owner, rather than ending mid-sentence.
 */
export function broadcastSms(data: {
  restaurantName: string;
  body: string;
  offer?: { promoCode: string | null; url: string };
}): string {
  const lead = brandLead(data.restaurantName);
  const tail = smsTail(data.offer?.url, data.offer?.promoCode);
  return textMessage('broadcast', [lead, gsm7(data.body).trim(), tail]);
}
