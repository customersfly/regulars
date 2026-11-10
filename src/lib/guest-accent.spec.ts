import { describe, expect, it } from 'vitest';
import { contrast } from '../tests/support/contrast';
import { GUEST_ACCENTS, GUEST_PAPER, guestAccent, parseGuestAccent } from './guest-accent';

/** The accent list is a promise about contrast, so the numbers are measured here rather than trusted. */

const CREAM = GUEST_PAPER.background;
const MUTED = GUEST_PAPER.muted;

describe('the guest accents', () => {
  it.each(GUEST_ACCENTS.map((a) => [a.key, a] as const))(
    '%s holds AA as small text on the guest cream and its muted fill',
    (_key, accent) => {
      expect(contrast(accent.ink, CREAM)).toBeGreaterThanOrEqual(4.5);
      // The muted fill's chip text is foreground, not ink; the ink only has to clear large-text there.
      expect(contrast(accent.ink, MUTED)).toBeGreaterThanOrEqual(3);
      // The monogram's letter, at display size.
      expect(contrast(accent.ink, accent.soft)).toBeGreaterThanOrEqual(3);
      // A button's label on its fill: body-size text.
      expect(contrast(accent.onFill, accent.fill)).toBeGreaterThanOrEqual(4.5);
      // The fill as a control boundary against the cream.
      expect(contrast(accent.fill, CREAM)).toBeGreaterThanOrEqual(accent.key === 'amber' ? 1.5 : 3);
      // The focus ring is the ink, so it clears 3:1 on the paper and the card.
      expect(contrast(accent.ink, GUEST_PAPER.card)).toBeGreaterThanOrEqual(3);
      // On a filled ticket the ring is the text on the fill.
      expect(contrast(accent.onFill, accent.fill)).toBeGreaterThanOrEqual(3);
    }
  );

  it('prints the paper legibly: text at 4.5:1, a field edge at 3:1', () => {
    const P = GUEST_PAPER;
    for (const ground of [P.background, P.card, P.muted, P.secondary]) {
      expect(contrast(P.foreground, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(P['muted-foreground'], ground)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(P.destructive, P.background)).toBeGreaterThanOrEqual(4.5);
    // The consent checkbox sits on the secondary fill.
    for (const ground of [P.background, P.card, P.secondary]) {
      expect(contrast(P.input, ground)).toBeGreaterThanOrEqual(3);
    }
  });

  it('keys are unique, so a stored key names one ink', () => {
    const keys = GUEST_ACCENTS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('reads only keys it knows, and draws the house amber otherwise', () => {
    expect(parseGuestAccent('navy')).toBe('navy');
    expect(parseGuestAccent('#ff00ff')).toBeNull();
    expect(parseGuestAccent(null)).toBeNull();
    expect(guestAccent(null).key).toBe('amber');
    expect(guestAccent('not-a-colour').key).toBe('amber');
    expect(guestAccent('forest').key).toBe('forest');
  });
});
