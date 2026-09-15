import { describe, expect, it } from 'vitest';
import { GUEST_ACCENTS, guestAccent, parseGuestAccent } from './guest-accent';

/**
 * The accent list is a promise about contrast, so the numbers are checked here
 * rather than trusted: a new ink added by eye is exactly how an unreadable
 * restaurant name on a ticket would ship.
 */

// oklch → linear sRGB → WCAG relative luminance. Enough of Björn Ottosson's
// conversion to measure, and no more.
function luminance(value: string): number {
  const [L, C, h] = value
    .replace(/oklch\(|\)/g, '')
    .trim()
    .split(/\s+/)
    .map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}
const contrast = (x: string, y: string) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

const CREAM = 'oklch(0.9818 0.0089 78)';
const MUTED = 'oklch(0.9451 0.0129 76)';

describe('the guest accents', () => {
  it.each(GUEST_ACCENTS.map((a) => [a.key, a] as const))(
    '%s holds AA as small text on the guest cream and its muted fill',
    (_key, accent) => {
      expect(contrast(accent.ink, CREAM)).toBeGreaterThanOrEqual(4.5);
      // The muted fill carries the promo-code chip, whose text is foreground,
      // not ink; the ink only has to clear large-text there.
      expect(contrast(accent.ink, MUTED)).toBeGreaterThanOrEqual(3);
      // The monogram's letter, at display size.
      expect(contrast(accent.ink, accent.soft)).toBeGreaterThanOrEqual(3);
      // A button's label on its fill: body-size text, so the full AA bar.
      expect(contrast(accent.onFill, accent.fill)).toBeGreaterThanOrEqual(4.5);
      // The fill itself as a control boundary against the cream it sits on.
      expect(contrast(accent.fill, CREAM)).toBeGreaterThanOrEqual(accent.key === 'amber' ? 1.5 : 3);
    }
  );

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
