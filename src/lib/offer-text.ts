/**
 * Naming a set of offers in one line of prose, shared by the signup page, the
 * email preheaders and the welcome text. Framework-free; must never import from
 * `$lib/server`.
 */

export interface OfferLike {
  description: string;
  promoCode: string | null;
}

/**
 * "A", "A or B", "A, B or C". "or" by default because the guest picks one;
 * "and" would promise every gift. Blank descriptions are dropped.
 */
export function joinOffers(descriptions: string[], conjunction: 'and' | 'or' = 'or'): string {
  const parts = descriptions.map((d) => d.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts[parts.length - 1]}`;
}

/** Opening words that read as grammar rather than as part of a gift's name. */
const LEADING_WORDS = new Set(['a', 'an', 'the', 'one', 'free', 'complimentary']);

/**
 * One gift's description, set mid-sentence. Only a leading article-like word is
 * lowercased: restaurants write their own proper nouns.
 */
export function midSentence(description: string): string {
  const text = description.trim();
  const match = /^(\S+)(\s|$)/.exec(text);
  if (!match || !LEADING_WORDS.has(match[1].toLowerCase())) return text;
  return match[1].toLowerCase() + text.slice(match[1].length);
}

/**
 * What a text message says about a set of gifts. One gift keeps its own
 * description and code; several become a count with no code, because a joined
 * list gets clamped mid-offer and a segment cannot hold two codes.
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

/** "gift" or "gifts", for copy that has to agree with the set it describes. */
export function giftWord(count: number, singular = 'gift'): string {
  return count === 1 ? singular : `${singular}s`;
}
