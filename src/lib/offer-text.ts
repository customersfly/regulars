import { listOr } from '#lib/format.js';

// Naming a set of gifts in a line of prose: the signup page, email preheaders and texts.
// Shared with the browser.

export interface OfferLike {
  description: string;
  promoCode: string | null;
}

/** "A", "A or B", "A, B or C": "or" because the guest picks one. Blank descriptions drop. */
export function joinOffers(descriptions: string[]): string {
  return listOr(descriptions.map((d) => d.trim()).filter(Boolean));
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** A count of gifts in running copy: words up to nine ("one of three"), figures past it. */
export function numberWord(n: number, { capital = false } = {}): string {
  const word = NUMBER_WORDS[n] ?? String(n);
  return capital ? word[0].toUpperCase() + word.slice(1) : word;
}

/** Opening words that read as grammar rather than as part of a gift's name. */
const LEADING_WORDS = new Set(['a', 'an', 'the', 'one', 'free', 'complimentary']);

/** A gift's description set mid-sentence: only a leading article-like word is lowercased. */
export function midSentence(description: string): string {
  const text = description.trim();
  const match = /^(\S+)(\s|$)/.exec(text);
  if (!match || !LEADING_WORDS.has(match[1].toLowerCase())) return text;
  return match[1].toLowerCase() + text.slice(match[1].length);
}

/**
 * What a text says about a set of gifts. One gift keeps its description and code; several
 * become a count with no code, because a segment cannot hold two codes.
 */
export function smsOfferText(offers: OfferLike[]): {
  offerDescription: string;
  promoCode: string | null;
} {
  if (offers.length === 1) {
    return { offerDescription: offers[0].description, promoCode: offers[0].promoCode };
  }
  return { offerDescription: `Pick one of ${offers.length} gifts`, promoCode: null };
}
