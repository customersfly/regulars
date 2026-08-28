// Shared building blocks for SMS. There is no markup here — the whole job is
// fitting inside one GSM-7 segment, which is what these helpers enforce. These
// same functions render the real sends, the on-screen previews in
// /demo/messages, and the broadcast composer's live character budget.
//
// Framework-free and outside `$lib/server` on purpose: the composer counts
// septets in the browser as the owner types, and it has to count them the same
// way the send does. Two implementations of "does this fit?" is how a composer
// promises one segment and the bill says two. Same rule as `$lib/dashboard`
// and `$lib/wall-clock` — this module must never import from `$lib/server`.

// GSM 03.38 basic set, minus the escape byte. A single character outside this
// (and the extension set below) switches the *entire* message to UCS-2, which
// drops the one-segment budget from 160 characters to 70 — so we fold text into
// this alphabet rather than let a stray curly quote double the cost and halve
// the room for every send.
const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';

// Reachable only behind an escape byte, so each of these costs two septets.
const GSM7_EXTENDED = '\f^{}\\[~]|€';

// Characters with a faithful ASCII equivalent. Anything not listed here and not
// in the alphabet above falls through to diacritic stripping, then is dropped.
// The four space variants are named in a trailing comment each, because on
// screen they are indistinguishable from a plain space and from each other — a
// keyboard-normalising editor that collapses one of them produces a duplicate
// key, which silently overwrites its neighbour rather than failing.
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

// A long restaurant name would crowd out the message it introduces. One value
// for every template — and for the composer's preview, which renders the same
// lead the send assembles. It lived as a private constant in five template
// files once, which is how the preview drifted to an unclamped name.
export const BRAND_MAX = 24;

// Below this, a description fragment reads as a glitch rather than a teaser.
export const MIN_DESCRIPTION = 12;

/**
 * Which channels a campaign sends on — the `campaign.channels` column, read.
 *
 * Two named predicates rather than string comparisons at each call site:
 * 'both' means "email *and* sms", so every reader has to remember to test two
 * values, and the one that forgets sends nothing to half its list without
 * failing.
 *
 * They live here, not in `$lib/server/sending.ts`, because the broadcast
 * composer asks the same question in the browser — which fields to show,
 * which halves to validate — and a component cannot import `$lib/server`.
 * Private copies in the composer were how a future channel value would have
 * updated the sends and not the form. The server's sending.ts re-exports
 * them, so its callers see one module for every eligibility rule.
 */
export function sendsEmail(channels: string): boolean {
  return channels === 'email' || channels === 'both';
}

/** Whether this campaign texts at all. See `sendsEmail`. */
export function sendsSms(channels: string): boolean {
  return channels === 'sms' || channels === 'both';
}

// Required on the first message of a marketing program (CTIA guidelines). Every
// template carries it, not just the first: one shared toll-free number sends for
// every restaurant, so "is this guest's first message from this program?" is a
// question we cannot answer per restaurant.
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
    // Last resort: strip diacritics, so "ř" degrades to "r" rather than
    // vanishing. Characters with no ASCII skeleton at all — emoji, CJK — are
    // dropped, because a message that silently costs twice as much and loses
    // half its length budget is worse than one missing a decorative glyph.
    for (const c of char.normalize('NFD').replace(/\p{M}/gu, '')) {
      if (GSM7_BASIC.includes(c)) out += c;
    }
  }
  return out;
}

/** Septet cost of an already-folded string; extension characters cost two. */
export function septets(value: string): number {
  let total = 0;
  for (const char of value) total += GSM7_EXTENDED.includes(char) ? 2 : 1;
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
 * The brand line that leads every text. Every restaurant sends from the same
 * toll-free number, so this is the only sender identification a guest gets —
 * and the composer's preview must render it exactly as the send will, clamp
 * and folding included.
 */
export function brandLead(restaurantName: string): string {
  return `${clampBrand(restaurantName)}:`;
}

/**
 * An offer's own tail: the tracked ordering link, led by the promo code when
 * the campaign has one. A trimmed code is wrong and a trimmed URL is dead, so
 * this part never gives way — everything else in a template is measured
 * against what it leaves.
 */
export function offerTail(url: string, code?: string | null): string {
  return code ? `Code: ${gsm7(code)} ${gsm7(url)}` : gsm7(url);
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
    const cost = GSM7_EXTENDED.includes(char) ? 2 : 1;
    if (used + cost > budget) break;
    out += char;
    used += cost;
  }
  // Back off to the last word boundary, unless doing so would throw away most
  // of what we kept — a single long word is better than nothing.
  const boundary = out.lastIndexOf(' ');
  const trimmed = boundary > budget / 2 ? out.slice(0, boundary) : out;
  return trimmed.replace(/[\s,;:.-]+$/, '');
}
