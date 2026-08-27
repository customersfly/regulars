import { describe, expect, it } from 'vitest';
import {
  BRAND_MAX,
  brandLead,
  clamp,
  clampBrand,
  gsm7,
  offerTail,
  segments,
  septets,
  SMS_LIMIT,
  STOP_NOTICE
} from './sms';

/**
 * The septet arithmetic itself. The templates' own specs assert that each
 * assembled message fits; these assert that "fits" means the same thing here as
 * it does at the carrier — and, now that the broadcast composer counts with
 * these same functions in the browser, that the count an owner sees while
 * typing is the count the send is billed for.
 */

describe('gsm7', () => {
  it('leaves text that is already GSM-7 alone', () => {
    const value = "Tony's Pizza: 20% off! Code: T-ABC234";
    expect(gsm7(value)).toBe(value);
  });

  it('folds the punctuation a phone keyboard produces', () => {
    // Curly quotes and en dashes arrive from any owner composing on a Mac or a
    // phone, and a single one of them costs the whole message its budget.
    expect(gsm7('“It’s a — treat…”')).toBe('"It\'s a - treat..."');
  });

  it('strips diacritics rather than dropping the letter', () => {
    expect(gsm7('Křižovatka')).toBe('Krizovatka');
  });

  it('keeps the accented letters the GSM alphabet actually has', () => {
    // é, ü, ñ, ä, ö and à are in the basic set, so folding them to ASCII would
    // misspell a restaurant's name for no saving at all.
    expect(gsm7('Café Über Señor Ärger')).toBe('Café Über Señor Ärger');
  });

  it('strips the accented letters it does not have', () => {
    // ë is not in the set — it costs nothing to keep the letter underneath, and
    // keeping the character itself would cost the message half its budget.
    expect(gsm7('Zoë')).toBe('Zoe');
  });

  it('drops what has no ASCII skeleton at all', () => {
    // An emoji or a CJK character cannot be represented, and keeping it would
    // switch the entire message to UCS-2 — 70 characters instead of 160. The
    // surrounding spaces stay: the fold works character by character and has no
    // view on the whitespace an author typed.
    expect(gsm7('Free pizza 🍕 今日')).toBe('Free pizza  ');
  });

  it('never emits a character that would force UCS-2', () => {
    const folded = gsm7('🍕 “smart” quotes — ř, 今日, ½');
    expect(septets(folded)).toBe([...folded].length + countExtended(folded));
  });
});

/** Extension characters cost two septets; used to prove the count above. */
function countExtended(value: string): number {
  return [...value].filter((c) => '\f^{}\\[~]|€'.includes(c)).length;
}

describe('septets', () => {
  it('counts one per character', () => {
    expect(septets('abc')).toBe(3);
  });

  it('counts two for the extension set, which is what makes a euro sign expensive', () => {
    expect(septets('€')).toBe(2);
    expect(septets('a{b}c')).toBe(7);
  });
});

describe('segments', () => {
  it('bills one message up to the limit', () => {
    expect(segments('x'.repeat(SMS_LIMIT))).toBe(1);
  });

  it('bills two the moment it goes over, because the multipart header costs room', () => {
    // 161 septets do not fit in one part *or* leave 160 for the first of two:
    // a split message carries a header, so each part holds 153.
    expect(segments('x'.repeat(SMS_LIMIT + 1))).toBe(2);
    expect(segments('x'.repeat(306))).toBe(2);
    expect(segments('x'.repeat(307))).toBe(3);
  });

  it('counts an extension character against the same budget', () => {
    expect(segments('€'.repeat(80))).toBe(1);
    expect(segments('€'.repeat(81))).toBe(2);
  });
});

describe('clamp', () => {
  it('returns text that already fits untouched', () => {
    expect(clamp('short', 20)).toBe('short');
  });

  it('cuts on a word boundary rather than mid-word', () => {
    expect(clamp('A free starter on your next visit', 20)).toBe('A free starter on');
  });

  it('keeps a single long word rather than returning nothing', () => {
    // Backing off to a word boundary would leave an empty string here, which
    // reads as a broken message rather than a truncated one.
    expect(clamp('Supercalifragilistic', 10)).toBe('Supercalif');
  });

  it('never returns more than the budget, extension characters included', () => {
    const clamped = clamp('€€€€€€€€€€', 5);
    expect(septets(clamped)).toBeLessThanOrEqual(5);
  });

  it('leaves no dangling punctuation where it cut', () => {
    // The cut lands after "wine", but the word-boundary back-off still applies
    // and takes the comma with it — a fragment ending in "," reads as a
    // truncation bug to the guest, which is worse than one word less.
    expect(clamp('Free dessert, wine, and coffee', 18)).toBe('Free dessert');
  });
});

describe('brandLead', () => {
  it('clamps and folds exactly as the send does', () => {
    // This is the composer's preview contract: the preview renders this same
    // lead, so a long or curly-quoted restaurant name must come out identical
    // here and in the sent message. Five templates once carried their own
    // BRAND_MAX for this; one drifted preview was the price.
    const long = "Giuseppe's Family Trattoria & Pizzeria";
    expect(septets(brandLead(long))).toBeLessThanOrEqual(BRAND_MAX + 1);
    expect(brandLead(long)).toBe(`${clampBrand(long)}:`);
    expect(brandLead('Café “Nine”')).toBe('Café "Nine":');
  });
});

describe('offerTail', () => {
  it('folds the code and the URL', () => {
    expect(offerTail('https://x.test/go/abc', 'BOGOPIZZA')).toBe(
      'Code: BOGOPIZZA https://x.test/go/abc'
    );
  });

  it('is the URL alone when the campaign has no promo code', () => {
    expect(offerTail('https://x.test/go/abc', null)).toBe('https://x.test/go/abc');
    expect(offerTail('https://x.test/go/abc')).toBe('https://x.test/go/abc');
  });
});

describe('STOP_NOTICE', () => {
  it('is GSM-7, so carrying it on every message costs the same everywhere', () => {
    expect(gsm7(STOP_NOTICE)).toBe(STOP_NOTICE);
  });
});
