import { firstName } from '$lib/guest-name';
import { joinOffers, type OfferLike } from '$lib/offer-text';
import { redeemsInStore, redeemsOnline, type Redemption } from '$lib/redemption';
import type { EmailMessage } from '../resend';
import {
  button,
  detailRows,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  note,
  offerTicket,
  offerTickets,
  paragraph,
  type GuestLetterhead
} from './layout';

/**
 * Every email a guest receives, composed through `compose` in messages.ts (the
 * resubscribe confirmation aside, which enrollment sends). The offer-bearing
 * ones share one way of presenting an offer and wording its doors, so the
 * welcome, the reminder, the birthday, the reward and an offer drop cannot drift.
 */

/** A set of gifts behind one tracked link: the welcome's and the reminder's. */
export interface OfferSet {
  gifts: OfferLike[];
  /** The tracked /go/{token} link. */
  offerUrl: string;
  redemption: Redemption;
}

/** One gift behind its tracked link: the birthday's, the reward's, an offer drop's. */
export interface SingleOffer {
  gift: OfferLike;
  offerUrl: string;
  redemption: Redemption;
}

/** What a gift's code is for, beside the code on its ticket and in the text. */
const CODE_LABEL: Record<Redemption, string> = {
  online: 'Use code at checkout',
  'in-store': 'Code for staff',
  both: 'Code at checkout or at the counter'
};

/**
 * What the offer button says and what the sentence over it asks. `thing` is
 * the template's word for the offer; `many` is whether the link carries a choice.
 */
function offerCta(
  redemption: Redemption,
  hasCode: boolean,
  thing: string,
  many: boolean
): { lead: string; button: string; textLabel: string } {
  const online = redeemsOnline(redemption);
  const inStore = redeemsInStore(redemption);
  if (online && inStore) {
    if (many) {
      return {
        lead: hasCode
          ? 'Tap the button below and pick one: order online with its code at checkout, or show it to staff in the restaurant.'
          : 'Tap the button below and pick one: order online, or show it to staff in the restaurant.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`
      };
    }
    return {
      lead: hasCode
        ? 'Tap the button below: order online with the code at checkout, or show it to staff in the restaurant.'
        : `Tap the button below: order online, or show it to staff in the restaurant. Your ${thing} comes with it.`,
      button: `Use my ${thing}`,
      textLabel: `Use your ${thing} here`
    };
  }
  if (inStore) {
    return {
      lead: many
        ? 'Tap the button below on your next visit, pick one and show it to a member of staff.'
        : `Tap the button below on your next visit and show your ${thing} to a member of staff.`,
      button: many ? `Pick my ${thing}` : `Show my ${thing}`,
      textLabel: many ? `Pick your ${thing}` : `Your ${thing}`
    };
  }
  if (many) {
    return {
      lead: hasCode
        ? 'Use the link below to pick one and order. Enter its code at checkout.'
        : 'Use the link below to pick one and order.',
      button: `Pick my ${thing}`,
      textLabel: `Pick your ${thing} here`
    };
  }
  return {
    lead: hasCode
      ? 'Use the link below to order and enter the code at checkout.'
      : `Use the link below to order. Your ${thing} comes with it.`,
    button: 'Order now',
    textLabel: 'Order here'
  };
}

/** An offer in both bodies of an email. */
interface OfferBlock {
  html: string;
  text: string;
}

/** One gift: its ticket, the sentence and the button; in text the gift, its code line and the link. */
function offerBlock(data: SingleOffer & { accent?: string | null }, thing: string): OfferBlock {
  const { gift } = data;
  const cta = offerCta(data.redemption, Boolean(gift.promoCode), thing, false);
  const ink = emailInk(data.accent);
  const codeLabel = CODE_LABEL[data.redemption];
  const codeLine = gift.promoCode ? `${codeLabel}: ${gift.promoCode}\n` : '';
  return {
    html: `${offerTicket(gift, ink, codeLabel)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `${gift.description}\n\n${codeLine}${cta.textLabel}: ${data.offerUrl}`
  };
}

/**
 * A set of gifts behind one tracked link: a ticket each, then the one button;
 * in text a line per gift with its own code, then the link. Any gift's code
 * asks for the code wording.
 */
function offerSetBlock(data: OfferSet & { accent?: string | null }): OfferBlock {
  const hasCode = data.gifts.some((g) => g.promoCode);
  const cta = offerCta(data.redemption, hasCode, 'gift', data.gifts.length > 1);
  const ink = emailInk(data.accent);
  const lines = data.gifts
    .map((g) => `- ${g.description}${g.promoCode ? ` (code ${g.promoCode})` : ''}`)
    .join('\n');
  return {
    html: `${offerTickets(data.gifts, ink, CODE_LABEL[data.redemption])}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `${lines}\n\n${cta.textLabel}: ${data.offerUrl}`
  };
}

export function welcomeOfferEmail(data: GuestLetterhead & OfferSet): EmailMessage {
  const many = data.gifts.length > 1;
  const offers = offerSetBlock(data);
  return guestEmail(data, {
    subject: many
      ? `Welcome to ${data.restaurantName}: pick your gift inside`
      : `Welcome to ${data.restaurantName}: your gift is inside`,
    preheader: joinOffers(data.gifts.map((g) => g.description)),
    contentHtml: `
${heading(`You're officially a VIP, ${firstName(data.name)}!`)}
${paragraph(`Thanks for joining the ${escapeHtml(data.restaurantName)} VIP list. As a welcome gift, ${many ? 'pick one of these' : "here's something"} for your next order:`)}
${offers.html}
${note('See you soon!')}`,
    text: `You're officially a VIP, ${firstName(data.name)}!

Thanks for joining the ${data.restaurantName} VIP list. As a welcome gift${many ? ', pick one of these' : ''}:

${offers.text}`
  });
}

/**
 * Four to seven days after an unused offer. Welcome, birthday and reward
 * offers all reach it, so it never says "welcome gift". A guest who has picked
 * is engaged and never reminded, so it lists every gift.
 */
export function reminderEmail(data: GuestLetterhead & OfferSet): EmailMessage {
  const many = data.gifts.length > 1;
  const offers = offerSetBlock(data);
  return guestEmail(data, {
    subject: many
      ? `Your ${data.restaurantName} gift is still waiting: pick one`
      : `Your ${data.restaurantName} gift is still waiting`,
    preheader: `Don't forget: ${joinOffers(data.gifts.map((g) => g.description))}`,
    contentHtml: `
${heading(`Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}`)}
${paragraph(many ? `Just a friendly reminder: you haven't picked your gift from ${escapeHtml(data.restaurantName)} yet:` : `Just a friendly reminder: your gift from ${escapeHtml(data.restaurantName)} hasn't been used yet:`)}
${offers.html}`,
    text: `Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}.

${many ? `You haven't picked your gift from ${data.restaurantName} yet:` : `Your gift from ${data.restaurantName} hasn't been used yet:`}

${offers.text}`
  });
}

/** The birthday offer. Never says how old anyone is: signup collects no year. */
export function birthdayEmail(data: GuestLetterhead & SingleOffer): EmailMessage {
  const offer = offerBlock(data, 'treat');
  return guestEmail(data, {
    subject: `Happy birthday from ${data.restaurantName}`,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(`Happy birthday, ${firstName(data.name)}!`)}
${paragraph(`Everyone at ${escapeHtml(data.restaurantName)} hopes you have a wonderful day. Here is something from us to mark it.`)}
${offer.html}`,
    text: `Happy birthday, ${firstName(data.name)}!

Everyone at ${data.restaurantName} hopes you have a wonderful day. Here is something from us to mark it.

${offer.text}`
  });
}

/** Sent when a friend the guest invited uses their welcome gift. An empty `friendName` reads as "A friend you invited". */
export function referralRewardEmail(
  data: GuestLetterhead & SingleOffer & { friendName: string }
): EmailMessage {
  const offer = offerBlock(data, 'reward');
  const friend = firstName(data.friendName) || 'A friend you invited';
  return guestEmail(data, {
    subject: `Your thank-you from ${data.restaurantName}`,
    preheader: `${friend} used their welcome gift. Here is yours.`,
    contentHtml: `
${heading(`Thank you, ${firstName(data.name)}!`)}
${paragraph(`${escapeHtml(friend)} joined the ${escapeHtml(data.restaurantName)} VIP list with your link and used their welcome gift. Here is something from us to say thanks.`)}
${offer.html}`,
    text: `Thank you, ${firstName(data.name)}!

${friend} joined the ${data.restaurantName} VIP list with your link and used their welcome gift. Here is something from us to say thanks.

${offer.text}`
  });
}

/**
 * An hour after a guest who joined at the restaurant uses their welcome gift.
 * `reward` is the owner's wording ("$5 off $15"); `cap` how many one guest may
 * earn. The button opens a ready-to-send email in the guest's own mail app.
 */
export function referralInviteEmail(
  data: GuestLetterhead & { referralUrl: string; reward: string; cap: number }
): EmailMessage {
  const ink = emailInk(data.accent);
  const limit =
    data.cap === 1 ? 'You can earn this once.' : `You can earn this up to ${data.cap} times.`;
  const shareSubject = `A welcome gift at ${data.restaurantName}`;
  const shareBody = `I joined the ${data.restaurantName} VIP list. Join with my link and you get a welcome gift: ${data.referralUrl}`;
  const share = `mailto:?subject=${encodeURIComponent(shareSubject)}&body=${encodeURIComponent(shareBody)}`;
  return guestEmail(data, {
    subject: `Share ${data.restaurantName} with a friend`,
    preheader: `Invite a friend and get ${data.reward}`,
    contentHtml: `
${heading(`Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?`)}
${paragraph(`Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you <strong>${escapeHtml(data.reward)}</strong> as a thank-you.`)}
${detailRows([['Your link', `<a href="${escapeHtml(data.referralUrl)}">${escapeHtml(data.referralUrl)}</a>`]])}
${button(share, 'Send it to a friend', ink)}
${note(limit)}`,
    text: `Know someone who would love ${data.restaurantName}, ${firstName(data.name)}?

Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you ${data.reward} as a thank-you.

Your link: ${data.referralUrl}

${limit}`
  });
}

/** A day to three days after the guest first uses their gift. Links to Google directly. */
export function reviewRequestEmail(data: GuestLetterhead & { reviewUrl: string }): EmailMessage {
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: `How was your visit to ${data.restaurantName}?`,
    preheader: `We'd love to hear what you thought`,
    contentHtml: `
${heading(`Thanks for coming back, ${firstName(data.name)}!`)}
${paragraph(`It was great to see you again at ${escapeHtml(data.restaurantName)}. If you enjoyed your visit, would you take 30 seconds to share it?`)}
${paragraph('A quick Google review makes a huge difference for a small independent restaurant.', { muted: true, margin: '0' })}
${button(data.reviewUrl, 'Leave a quick review', ink)}
${note('Thank you. It means a lot.')}`,
    text: `Thanks for coming back, ${firstName(data.name)}!

It was great to see you again at ${data.restaurantName}. If you enjoyed your visit, would you take 30 seconds to share it? A quick Google review makes a huge difference for a small independent restaurant.

Leave a review: ${data.reviewUrl}

Thank you. It means a lot.`
  });
}

/**
 * A one-time campaign. The owner's `body` is plain text: escaped, blank lines
 * make paragraphs and a single newline a line break, never markup. An offer
 * drop carries `offer`; an announcement is the same message without it.
 */
export function broadcastEmail(
  data: GuestLetterhead & { subject: string; body: string; offer?: SingleOffer }
): EmailMessage {
  const offer = data.offer ? offerBlock({ ...data.offer, accent: data.accent }, 'offer') : null;
  const paragraphs = data.body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => paragraph(escapeHtml(block).replaceAll('\n', '<br />')))
    .join('\n');

  return guestEmail(data, {
    subject: data.subject,
    preheader: data.subject,
    contentHtml: `
${heading(`Hi ${firstName(data.name)},`)}
${paragraphs}${offer ? `\n${offer.html}` : ''}`,
    text: `Hi ${firstName(data.name)},

${data.body.trim()}${offer ? `\n\n${offer.text}` : ''}`
  });
}

/**
 * The one email an opted-out address may still receive: the tokenised
 * /resubscribe link, the only thing that can clear the opt-out. It carries no
 * unsubscribe link, since the reader is already unsubscribed.
 */
export function confirmResubscribeEmail(
  data: Omit<GuestLetterhead, 'name' | 'unsubscribeUrl'> & { resubscribeUrl: string }
): EmailMessage {
  const ink = emailInk(data.accent);
  return guestEmail(data, {
    subject: `Confirm your subscription to ${data.restaurantName}`,
    preheader: `Confirm you'd like to rejoin the ${data.restaurantName} VIP list`,
    contentHtml: `
${heading('One quick confirmation')}
${paragraph(`You, or someone using your email address, asked to rejoin the ${escapeHtml(data.restaurantName)} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.`)}
${button(data.resubscribeUrl, 'Yes, resubscribe me', ink)}
${paragraph("If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.", { muted: true, margin: '0' })}`,
    text: `One quick confirmation

You, or someone using your email address, asked to rejoin the ${data.restaurantName} VIP list. You'd previously unsubscribed, so we won't email you again until you say it's you.

Confirm here: ${data.resubscribeUrl}

If this wasn't you, just ignore this email. Nothing changes and you'll stay unsubscribed.`
  });
}
