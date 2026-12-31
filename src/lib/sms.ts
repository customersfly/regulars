// The SMS arithmetic: the one place that counts septets, for the send and for the composer's
// live budget in the browser alike. Shared with the browser, so it imports nothing from the server.

// GSM 03.38 basic set, minus the escape byte. A single character outside this
// and the extension set switches the whole message to UCS-2 (70 chars a segment).
const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';

// Reachable only behind an escape byte, so each of these costs two septets.
const GSM7_EXTENDED = '\f^{}\\[~]|€';

// Characters with a faithful ASCII equivalent; anything else falls through to diacritic
// stripping, then is dropped. Escapes, because an editor that normalises one space variant
// would make a duplicate key that silently overwrites its neighbour.
const FOLDS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201a': "'",
  '\u201b': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u201e': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2022': '-',
  '\u2026': '...',
  '\u00a0': ' ',
  '\u2007': ' ',
  '\u2009': ' ',
  '\u202f': ' ',
  '\t': ' ',
  // Letters Unicode does not decompose into a base letter and an accent.
  Ł: 'L',
  ł: 'l',
  Đ: 'D',
  đ: 'd',
  Ð: 'D',
  ð: 'd',
  Ħ: 'H',
  ħ: 'h',
  Ŧ: 'T',
  ŧ: 't',
  Þ: 'Th',
  þ: 'th',
  Œ: 'OE',
  œ: 'oe',
  ı: 'i',
};

// One GSM-7 segment. Beyond this a message is split and billed per part.
export const SMS_LIMIT = 160;

/** The most texts one guest gets from one restaurant in any `days`: what signup and the legal pages promise. */
export const TEXT_LIMIT = { texts: 6, days: 30 };

// One value for every template and for the composer's preview, so the two cannot drift.
const BRAND_MAX = 24;

// Below this, a description fragment reads as a glitch rather than a teaser.
export const MIN_DESCRIPTION = 12;

/** Whether this campaign emails at all, read off `campaign.channels`. */
export function sendsEmail(channels: string): boolean {
  return channels === 'email' || channels === 'both';
}

/** Whether this campaign texts at all. See `sendsEmail`. */
export function sendsSms(channels: string): boolean {
  return channels === 'sms' || channels === 'both';
}

// Required on a marketing program's first message (CTIA). Every template
// carries it: one shared number sends for every restaurant, so "first" is unanswerable.
export const STOP_NOTICE = 'Reply STOP to opt out';

/** Folds text into GSM-7, so encoding can never silently change mid-message. */
export function gsm7(value: string): string {
  let out = '';
  for (const char of value) {
    if (GSM7_BASIC.includes(char) || GSM7_EXTENDED.includes(char)) {
      out += char;
      continue;
    }
    const folded = FOLDS[char];
    if (folded !== undefined) {
      out += folded;
      continue;
    }
    // Last resort: strip diacritics, so "ř" degrades to "r". Characters with no
    // ASCII skeleton at all (emoji, CJK) are dropped rather than doubling the cost.
    for (const c of char.normalize('NFD').replace(/\p{M}/gu, '')) {
      if (GSM7_BASIC.includes(c)) out += c;
    }
  }
  return out;
}

/** The characters `gsm7` leaves out altogether, such as emoji and Chinese or Cyrillic letters. */
export function dropped(value: string): string {
  return [...value.normalize('NFC')].filter((c) => !/\p{M}/u.test(c) && !gsm7(c)).join('');
}

/** Whether a Latin letter or a number is left once folded: without one, a text says nothing. */
export const legible = (value: string): boolean => /[\p{Script=Latin}\p{N}]/u.test(gsm7(value));

const septetsOf = (char: string) => (GSM7_EXTENDED.includes(char) ? 2 : 1);

/** Septet cost of an already-folded string; extension characters cost two. */
export function septets(value: string): number {
  let total = 0;
  for (const char of value) total += septetsOf(char);
  return total;
}

/** Billable segments: 160 septets alone, then 153 each once split (the balance
 *  goes to the multipart header). */
export function segments(value: string): number {
  const total = septets(value);
  return total <= SMS_LIMIT ? 1 : Math.ceil(total / 153);
}

export function clampBrand(restaurantName: string): string {
  // Letters left out of "寿司屋 Sushi Ya" leave their spaces behind.
  return clamp(gsm7(restaurantName).replace(/\s+/g, ' ').trim(), BRAND_MAX);
}

/** Leads every text: with one shared sender number, a guest has no other sender identification. */
export function brandLead(restaurantName: string): string {
  return `${clampBrand(restaurantName)}:`;
}

/**
 * How every text ends. Never clamped: a trimmed code is wrong, a trimmed URL is dead and
 * the notice is required.
 */
export function smsTail(url?: string, code?: string | null): string {
  if (!url) return STOP_NOTICE;
  return code ? `Code: ${gsm7(code)} ${gsm7(url)} ${STOP_NOTICE}` : `${gsm7(url)} ${STOP_NOTICE}`;
}

/**
 * Truncates to a septet budget on a word boundary. No ellipsis — "…" isn't
 * GSM-7 and "..." would eat three of the characters we're trying to save.
 */
export function clamp(value: string, budget: number): string {
  if (septets(value) <= budget) return value;
  let out = '';
  let used = 0;
  for (const char of value) {
    const cost = septetsOf(char);
    if (used + cost > budget) break;
    out += char;
    used += cost;
  }
  // Back off to the last word boundary, unless that would throw away most of what we kept.
  const boundary = out.lastIndexOf(' ');
  const trimmed = boundary > budget / 2 ? out.slice(0, boundary) : out;
  return trimmed.replace(/[\s,;:.-]+$/, '');
}
