import { firstName } from '#lib/guest-name.js';
import { joinOffers, type OfferLike } from '#lib/offer-text.js';
import type { Doors } from '#lib/redemption.js';
import type { EmailMessage } from '../resend';
import {
  button,
  emailInk,
  escapeHtml,
  guestEmail,
  heading,
  linkBlock,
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
  /** The restaurant's doors (`doorsOf`), which word the sentence and the button. */
  doors: Doors;
}

/** One gift behind its tracked link: the birthday's, the reward's, an offer drop's. */
export interface SingleOffer {
  gift: OfferLike;
  offerUrl: string;
  doors: Doors;
}

/**
 * The doors as the words see them. A restaurant with an online door and
 * nothing behind it yet (a setup gap) is worded as online: the 404 or the bare
 * page is the gap's to show, not the email's to explain. A phone with no site
 * is a call: the link opens the page, where the call door stands alone.
 */
function wordedDoors(doors: Doors): { online: boolean; call: boolean; inStore: boolean } {
  const call = doors.call && !doors.online;
  return { online: doors.online || (!call && !doors.store), call, inStore: doors.store };
}

/** What a gift's code is for, over the code on its ticket and beside it in the text. */
function codeLabelOf(doors: Doors): string {
  const { online, call, inStore } = wordedDoors(doors);
  if (online) return inStore ? 'Code at checkout or at the counter' : 'Use code at checkout';
  if (call) return inStore ? 'Code for your order or at the counter' : 'Code for your order';
  return 'Code for staff';
}

/**
 * What the offer button says and what the sentence over it asks. `thing` is
 * the template's word for the offer; `many` is whether the link carries a
 * choice. The sentence names the step, never the button's place on the page:
 * "below" and "tap" are wrong in a text body and on a desktop.
 */
function offerCta(
  doors: Doors,
  hasCode: boolean,
  thing: string,
  many: boolean
): { lead: string; button: string; textLabel: string } {
  const { online, call, inStore } = wordedDoors(doors);
  if (call && inStore) {
    if (many) {
      return {
        lead: hasCode
          ? 'Pick one on the next page, then call to order with its code or show it to staff in the restaurant.'
          : 'Pick one on the next page, then call to order or show it to staff in the restaurant.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`
      };
    }
    return {
      lead: hasCode
        ? 'Call to order and give the code, or show it to staff in the restaurant.'
        : 'Call to order, or show it to staff in the restaurant.',
      button: `Use my ${thing}`,
      textLabel: `Use your ${thing} here`
    };
  }
  if (call) {
    if (many) {
      return {
        lead: hasCode
          ? 'Pick one on the next page, then call to order and give its code.'
          : 'Pick one on the next page, then call to order.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`
      };
    }
    return {
      lead: hasCode
        ? 'Call to order and give the code.'
        : `Call to order. Your ${thing} comes with it.`,
      button: `Use my ${thing}`,
      textLabel: `Use your ${thing} here`
    };
  }
  if (online && inStore) {
    if (many) {
      return {
        lead: hasCode
          ? 'Pick one on the next page, then order online with its code at checkout or show it to staff in the restaurant.'
          : 'Pick one on the next page, then order online or show it to staff in the restaurant.',
        button: `Pick my ${thing}`,
        textLabel: `Pick your ${thing} here`
      };
    }
    return {
      lead: hasCode
        ? 'Order online with the code at checkout, or show it to staff in the restaurant.'
        : 'Order online, or show it to staff in the restaurant.',
      button: `Use my ${thing}`,
      textLabel: `Use your ${thing} here`
    };
  }
  if (inStore) {
    return {
      lead: many
        ? 'On your next visit, pick one and show it to a member of staff.'
        : `On your next visit, open your ${thing} and show it to a member of staff.`,
      button: many ? `Pick my ${thing}` : `Show my ${thing}`,
      textLabel: many ? `Pick your ${thing}` : `Your ${thing}`
    };
  }
  if (many) {
    return {
      lead: hasCode
        ? 'Pick one on the next page and order online. Enter its code at checkout.'
        : 'Pick one on the next page and order online.',
      button: `Pick my ${thing}`,
      textLabel: `Pick your ${thing} here`
    };
  }
  return {
    lead: hasCode
      ? 'Order online whenever you’re ready.'
      : `Order online. Your ${thing} comes with it.`,
    button: 'Order online',
    textLabel: 'Order online'
  };
}

/** An offer in both bodies of an email. */
interface OfferBlock {
  html: string;
  text: string;
}

/**
 * One gift: its ticket, the sentence and the button; in text the gift, its
 * code line, the same sentence and the link.
 */
function offerBlock(data: SingleOffer & { accent?: string | null }, thing: string): OfferBlock {
  const { gift } = data;
  const cta = offerCta(data.doors, Boolean(gift.promoCode), thing, false);
  const ink = emailInk(data.accent);
  const codeLabel = codeLabelOf(data.doors);
  const codeLine = gift.promoCode ? `${codeLabel}: ${gift.promoCode}\n` : '';
  return {
    html: `${offerTicket(gift, ink, codeLabel)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `${gift.description}\n${codeLine}\n${cta.lead}\n\n${cta.textLabel}: ${data.offerUrl}`
  };
}

/**
 * A set of gifts behind one tracked link: a ticket each, then the one button;
 * in text a line per gift with its own code line under it, then the sentence
 * and the link. Any gift's code asks for the code wording.
 */
function offerSetBlock(data: OfferSet & { accent?: string | null }): OfferBlock {
  const hasCode = data.gifts.some((g) => g.promoCode);
  const cta = offerCta(data.doors, hasCode, 'gift', data.gifts.length > 1);
  const ink = emailInk(data.accent);
  const codeLabel = codeLabelOf(data.doors);
  const lines = data.gifts
    .map((g) => `- ${g.description}${g.promoCode ? `\n  ${codeLabel}: ${g.promoCode}` : ''}`)
    .join('\n');
  return {
    html: `${offerTickets(data.gifts, ink, codeLabel)}
${paragraph(cta.lead, { muted: true })}
${button(data.offerUrl, cta.button, ink)}`,
    text: `${lines}\n\n${cta.lead}\n\n${cta.textLabel}: ${data.offerUrl}`
  };
}

export function welcomeOfferEmail(data: GuestLetterhead & OfferSet): EmailMessage {
  const many = data.gifts.length > 1;
  const offers = offerSetBlock(data);
  const title = `You’re a VIP, ${firstName(data.name)}`;
  const lead = (name: string) =>
    `Thanks for joining the ${name} VIP list. As a welcome gift, ${many ? 'pick one of these' : 'here’s something'} for your next order:`;
  return guestEmail(data, {
    subject: many
      ? `Welcome to ${data.restaurantName}: pick your gift inside`
      : `Welcome to ${data.restaurantName}: your gift is inside`,
    preheader: joinOffers(data.gifts.map((g) => g.description)),
    contentHtml: `
${heading(title)}
${paragraph(lead(escapeHtml(data.restaurantName)))}
${offers.html}
${note('See you soon.')}`,
    text: `${title}

${lead(data.restaurantName)}

${offers.text}

See you soon.`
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
  const title = `Still saving ${many ? 'one' : 'it'} for you, ${firstName(data.name)}`;
  const lead = (name: string) =>
    many
      ? `You haven’t picked your gift from ${name} yet.`
      : `Your gift from ${name} hasn’t been used yet.`;
  return guestEmail(data, {
    subject: many
      ? `Your ${data.restaurantName} gift is still waiting: pick one`
      : `Your ${data.restaurantName} gift is still waiting`,
    preheader: `Don’t forget: ${joinOffers(data.gifts.map((g) => g.description))}`,
    contentHtml: `
${heading(title)}
${paragraph(lead(escapeHtml(data.restaurantName)))}
${offers.html}`,
    text: `${title}

${lead(data.restaurantName)}

${offers.text}`
  });
}

/** The birthday offer. Never says how old anyone is: signup collects no year. */
export function birthdayEmail(data: GuestLetterhead & SingleOffer): EmailMessage {
  const offer = offerBlock(data, 'treat');
  const title = `Happy birthday, ${firstName(data.name)}`;
  const lead = (name: string) =>
    `Everyone at ${name} hopes you have a wonderful day. Here is something from us to mark it.`;
  return guestEmail(data, {
    subject: `Happy birthday from ${data.restaurantName}`,
    preheader: `A birthday treat from ${data.restaurantName}`,
    contentHtml: `
${heading(title)}
${paragraph(lead(escapeHtml(data.restaurantName)))}
${offer.html}`,
    text: `${title}

${lead(data.restaurantName)}

${offer.text}`
  });
}

/** Sent when a friend the guest invited uses their welcome gift. An empty `friendName` reads as "A friend you invited". */
export function referralRewardEmail(
  data: GuestLetterhead & SingleOffer & { friendName: string }
): EmailMessage {
  const offer = offerBlock(data, 'reward');
  const friend = firstName(data.friendName) || 'A friend you invited';
  const title = `Thank you, ${firstName(data.name)}`;
  const lead = (friendName: string, name: string) =>
    `${friendName} joined the ${name} VIP list with your link and used their welcome gift. Here is something from us to say thanks.`;
  return guestEmail(data, {
    subject: `Your thank-you from ${data.restaurantName}`,
    preheader: `${friend} used their welcome gift. Here is yours.`,
    contentHtml: `
${heading(title)}
${paragraph(lead(escapeHtml(friend), escapeHtml(data.restaurantName)))}
${offer.html}`,
    text: `${title}

${lead(friend, data.restaurantName)}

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
  const title = `Know someone who’d love ${data.restaurantName}, ${firstName(data.name)}?`;
  const lead = (reward: string) =>
    `Send them your personal link. They join the VIP list and get a welcome gift. When they use it, we send you ${reward} as a thank-you.`;
  return guestEmail(data, {
    subject: `Share ${data.restaurantName} with a friend`,
    preheader: `Invite a friend and get ${data.reward}`,
    contentHtml: `
${heading(title)}
${paragraph(lead(`<strong>${escapeHtml(data.reward)}</strong>`))}
${linkBlock(data.referralUrl, 'Your link')}
${button(share, 'Send it to a friend', ink)}
${note(limit)}`,
    text: `${title}

${lead(data.reward)}

Your link: ${data.referralUrl}

${limit}`
  });
}

/**
 * A day to three days after the guest first uses their gift. Links to Google
 * directly. A first use can be an online click (or a mail scanner's), so it
 * never assumes a visit happened, and it asks every guest the same way: Google
 * forbids asking only the happy ones.
 */
export function reviewRequestEmail(data: GuestLetterhead & { reviewUrl: string }): EmailMessage {
  const ink = emailInk(data.accent);
  const title = `How was ${data.restaurantName}, ${firstName(data.name)}?`;
  const ask =
    'If you have a minute, a Google review helps other guests find a small independent restaurant.';
  return guestEmail(data, {
    subject: `How was ${data.restaurantName}?`,
    preheader: 'A short review on Google helps other guests find us',
    contentHtml: `
${heading(title)}
${paragraph(ask, { margin: '0' })}
${button(data.reviewUrl, 'Review us on Google', ink)}
${note('Thank you.')}`,
    text: `${title}

${ask}

Review us on Google: ${data.reviewUrl}

Thank you.`
  });
}

/** The first words of a campaign, for the inbox preview: cut on a word, never mid-word. */
function snippet(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max + 1);
  const end = cut.lastIndexOf(' ');
  return `${(end > 0 ? cut.slice(0, end) : flat.slice(0, max)).replace(/[\s,.;:]+$/, '')}…`;
}

/**
 * A one-time campaign. The owner's subject is its heading and the owner's
 * `body` is plain text: escaped, blank lines make paragraphs and a single
 * newline a line break, never markup. The inbox preview is the body's opening,
 * so it does not repeat the subject. An offer drop carries `offer`; an
 * announcement is the same message without it.
 */
export function broadcastEmail(
  data: GuestLetterhead & { subject: string; body: string; offer?: SingleOffer }
): EmailMessage {
  const offer = data.offer ? offerBlock({ ...data.offer, accent: data.accent }, 'offer') : null;
  const blocks = data.body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const paragraphs = blocks
    .map((block) => paragraph(escapeHtml(block).replaceAll('\n', '<br />')))
    .join('\n');
  const greeting = `Hi ${firstName(data.name)},`;

  return guestEmail(data, {
    subject: data.subject,
    preheader: blocks.length ? snippet(blocks[0]) : data.subject,
    contentHtml: `
${heading(data.subject)}
${paragraph(escapeHtml(greeting))}
${paragraphs}${offer ? `\n${offer.html}` : ''}`,
    text: `${data.subject}

${greeting}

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
  const title = `Confirm you want emails from ${data.restaurantName}`;
  const lead = (name: string) =>
    `You, or someone using your email address, asked to rejoin the ${name} VIP list. You’d previously unsubscribed, so we won’t email you again until you say it’s you.`;
  const tail = 'If this wasn’t you, ignore this email. You’ll stay unsubscribed.';
  return guestEmail(data, {
    subject: `Confirm your subscription to ${data.restaurantName}`,
    preheader: `Confirm you’d like to rejoin the ${data.restaurantName} VIP list`,
    reason: 'You’re getting this one email because of that request.',
    contentHtml: `
${heading(title)}
${paragraph(lead(escapeHtml(data.restaurantName)))}
${button(data.resubscribeUrl, 'Yes, resubscribe me', ink)}
${paragraph(tail, { muted: true, margin: '0' })}`,
    text: `${title}

${lead(data.restaurantName)}

Confirm here: ${data.resubscribeUrl}

${tail}`
  });
}
