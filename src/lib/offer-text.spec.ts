import { describe, expect, it } from 'vitest';
import { joinOffers, midSentence, smsOfferText } from './offer-text';

/**
 * The prose a welcome set becomes: a choice, never a promise of every gift, and
 * a text that fits one segment whatever the restaurant wrote.
 */

describe('offer-text', () => {
  it('joins gifts as a choice, never every gift, dropping blank descriptions', () => {
    expect(
      [[], ['A free starter'], ['A free starter', 'A free dessert'], ['A', '  ', 'B', 'C']].map(
        joinOffers
      )
    ).toEqual(['', 'A free starter', 'A free starter or A free dessert', 'A, B or C']);
  });

  it('sets a gift mid-sentence by lowercasing only a leading article-like word, trimmed', () => {
    const rows: [description: string, midSentence: string][] = [
      ['A free starter', 'a free starter'],
      ['The chef’s tiramisù', 'the chef’s tiramisù'],
      ['Complimentary Limoncello', 'complimentary Limoncello'],
      ['  One dessert  ', 'one dessert'],
      ['Free', 'free'],
      ['', '']
    ];
    expect(rows.map(([description]) => midSentence(description))).toEqual(rows.map((r) => r[1]));
  });

  it('leaves a gift that opens on a name alone', () => {
    // Lowercasing the whole line was the first build: "aperol spritz".
    expect(midSentence('Aperol Spritz on the house')).toBe('Aperol Spritz on the house');
    expect(midSentence('Theo’s famous meatballs')).toBe('Theo’s famous meatballs');
  });

  it('texts one gift as itself and several as a count with no code', () => {
    // A joined list clamped mid-offer in the welcome text; a count cannot.
    const starter = { description: 'A free starter', promoCode: 'STARTER' };
    const knots = { description: 'Garlic knots on the house', promoCode: 'KNOTS' };
    expect(smsOfferText([starter])).toEqual({
      offerDescription: 'A free starter',
      promoCode: 'STARTER'
    });
    expect(smsOfferText([starter, knots, knots])).toEqual({
      offerDescription: 'Pick one of 3 gifts',
      promoCode: null
    });
  });
});
