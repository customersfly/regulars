/**
 * Naming a set of offers in one line of prose.
 *
 * A welcome offer can carry several gifts (decisions.md §52), and several
 * surfaces have to say so in running text: the signup page's pitch line, the
 * email preheaders, and the welcome text message. One module because they must
 * agree — a guest who reads a gift one way on the signup page and differently
 * worded in the text has caught us describing the same gift set twice.
 *
 * Framework-free and outside `$lib/server` on purpose: the signup page sets
 * its line in the browser, and the templates join the list on the server. Same rule as `$lib/sms` — this module must never import from
 * `$lib/server`.
 */

/** The kind of thing every caller has: a gift's text and its optional code. */
export interface OfferLike {
  description: string;
  promoCode: string | null;
}

/**
 * "A", "A or B", "A, B or C" — the serial comma left out deliberately, since
 * these are offer descriptions written by restaurants and often contain commas
 * of their own.
 *
 * "or" by default because the guest picks **one** (decisions.md §52): a line
 * that says "a free starter and a free dessert" promises both, and the page
 * behind the link will only let them take one. "and" stays for a list that
 * genuinely hands everything over.
 *
 * Empty strings are dropped rather than punctuated around: a set with a blank
 * description is a provisioning fault, and "A,  and C" would put it in front of
 * a guest.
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
 * One gift's description, set mid-sentence: "Join the VIP club and get a free
 * starter". Only a leading article-like word is lowercased. Lowercasing the
 * whole description was the first build, and it turned "Aperol Spritz on the
 * house" into "aperol spritz on the house" — restaurants write their own
 * proper nouns, and those are theirs to capitalise.
 */
export function midSentence(description: string): string {
  const text = description.trim();
  const match = /^(\S+)(\s|$)/.exec(text);
  if (!match || !LEADING_WORDS.has(match[1].toLowerCase())) return text;
  return match[1].toLowerCase() + text.slice(match[1].length);
}

/**
 * What a text message says about a set of gifts.
 *
 * One gift keeps today's message exactly: its own description, its own code
 * beside the link. **Several say how many there are to pick from, with no
 * code** — one GSM-7 segment has room for a short sentence once the brand, the
 * link and the STOP notice are counted (`$lib/sms`), and neither two codes nor
 * a list of restaurant-written descriptions fits. A joined list was tried
 * first; the templates clamp to the room left, and three ordinary descriptions
 * came out as "A free tiramisù on your next visit, A complimentary." — a text
 * that names one gift and cuts the next off mid-word. A count cannot be cut, and
 * the page behind the link carries every gift with its own code, so nothing is
 * promised that will not arrive.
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
