// Shared SMS building blocks: the one place that counts septets, for the send
// and for the composer's live budget in the browser alike. Framework-free;
// this module must never import from `$lib/server`.

// GSM 03.38 basic set, minus the escape byte. A single character outside this
// and the extension set switches the whole message to UCS-2 (70 chars a segment).
const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';

// Reachable only behind an escape byte, so each of these costs two septets.
const GSM7_EXTENDED = '\f^{}\\[~]|€';

// Characters with a faithful ASCII equivalent; anything else falls through to
// diacritic stripping, then is dropped. The space variants are named in a
// trailing comment each because an editor that normalises one produces a
// duplicate key that silently overwrites its neighbour.
const FOLDS: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '‚': "'",
  '‛': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '‐': '-',
  '‑': '-',
  '–': '-',
  '—': '-',
  '•': '-',
  '…': '...',
  ' ': ' ', // no-break space
  ' ': ' ', // figure space
  ' ': ' ', // thin space
  ' ': ' ', // narrow no-break space
  '\t': ' '
};

// One GSM-7 segment. Beyond this a message is split and billed per part.
export const SMS_LIMIT = 160;

// One value for every template and for the composer's preview, so the two cannot drift.
export const BRAND_MAX = 24;

// Below this, a description fragment reads as a glitch rather than a teaser.
export const MIN_DESCRIPTION = 12;

/**
 * Whether this campaign emails at all, read off `campaign.channels`. Here
 * rather than in `$lib/server/sending.ts` because the composer asks the same
 * question in the browser; sending.ts re-exports them.
 */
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

/** One folded character's cost: an extension character rides behind an escape byte. */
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

/** The restaurant's name, folded and clamped — the raw material of the lead. */
export function clampBrand(restaurantName: string): string {
  return clamp(gsm7(restaurantName), BRAND_MAX);
}

/**
 * The brand line that leads every text: with one shared sender number, this is
 * the only sender identification a guest gets.
 */
export function brandLead(restaurantName: string): string {
  return `${clampBrand(restaurantName)}:`;
}

/**
 * How every text ends: its link, led by the promo code when there is one, then
 * the STOP notice; the notice alone for a text with no link. Never clamped (a
 * trimmed code is wrong, a trimmed URL is dead and the notice is required);
 * everything else in a template is measured against what it leaves.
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
