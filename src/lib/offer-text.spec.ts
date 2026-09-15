import { describe, expect, it } from 'vitest';
import { giftWord, joinOffers, midSentence, smsOfferText } from './offer-text';

/**
 * The prose a welcome set becomes. A guest picks one gift (decisions.md §52),
 * so every surface that lists them has to offer a choice rather than promise
 * the lot, and a text message has to fit one segment whatever the restaurant
 * wrote.
 */

describe('joinOffers', () => {
  it('offers a choice by default', () => {
    expect(joinOffers(['A free starter'])).toBe('A free starter');
    expect(joinOffers(['A free starter', 'A free dessert'])).toBe(
      'A free starter or A free dessert'
    );
    expect(joinOffers(['A', 'B', 'C'])).toBe('A, B or C');
  });

  it('still lists everything when asked to', () => {
    expect(joinOffers(['A', 'B', 'C'], 'and')).toBe('A, B and C');
  });

  it('drops blank descriptions rather than punctuating around them', () => {
    expect(joinOffers(['A', '  ', 'C'])).toBe('A or C');
    expect(joinOffers([])).toBe('');
  });
});

describe('midSentence', () => {
  it('lowercases a leading article-like word', () => {
    expect(midSentence('A free starter')).toBe('a free starter');
    expect(midSentence('An espresso on us')).toBe('an espresso on us');
    expect(midSentence('The chef’s tiramisù')).toBe('the chef’s tiramisù');
    expect(midSentence('Free garlic knots')).toBe('free garlic knots');
    expect(midSentence('Complimentary Limoncello')).toBe('complimentary Limoncello');
  });

  it('leaves a gift that opens on a name alone', () => {
    // Lowercasing the whole line was the first build: "aperol spritz".
    expect(midSentence('Aperol Spritz on the house')).toBe('Aperol Spritz on the house');
    expect(midSentence('Theo’s famous meatballs')).toBe('Theo’s famous meatballs');
  });

  it('trims, and survives a one-word or empty description', () => {
    expect(midSentence('  One dessert  ')).toBe('one dessert');
    expect(midSentence('Free')).toBe('free');
    expect(midSentence('')).toBe('');
  });
});

describe('smsOfferText', () => {
  it('keeps one gift’s own description and code', () => {
    expect(smsOfferText([{ description: 'A free starter', promoCode: 'STARTER' }])).toEqual({
      offerDescription: 'A free starter',
      promoCode: 'STARTER'
    });
  });

  it('says how many gifts there are to pick from, with no code', () => {
    // A joined list clamped mid-offer in the welcome text; a count cannot.
    expect(
      smsOfferText([
        { description: 'A free tiramisù on your next visit', promoCode: 'WELCOME10' },
        {
          description: 'A complimentary limoncello with your first order',
          promoCode: 'LIMONCELLO'
        },
        { description: 'Garlic knots on the house', promoCode: 'KNOTS' }
      ])
    ).toEqual({ offerDescription: 'Pick one of 3 gifts', promoCode: null });
  });
});

describe('giftWord', () => {
  it('agrees with the count', () => {
    expect(giftWord(1)).toBe('gift');
    expect(giftWord(3)).toBe('gifts');
  });
});
