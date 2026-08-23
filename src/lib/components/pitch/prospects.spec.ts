import { describe, expect, it } from 'vitest';
import { GENERIC, GENERIC_PLACEMENTS, PROSPECTS, resolveProspect, type Placement } from './prospects';

/**
 * The profiles are data the slides trust blindly — a duplicate tier draws two
 * "#3" rows, a second `you` highlights a competitor, a group out of order
 * breaks the "At Lisa's / Next door / Around town" sections. The components
 * have no test harness (the suite runs server-side only), so the data's shape
 * is pinned here instead.
 */

const GROUP_ORDER = ['yours', 'neighbours', 'institutions'] as const;

function expectWellFormed(placements: Placement[]) {
  const tiers = placements.map((p) => p.tier);
  expect(new Set(tiers).size).toBe(tiers.length);
  expect(tiers).toEqual([...tiers].sort((a, b) => a - b));

  const groups = placements.map((p) => GROUP_ORDER.indexOf(p.group));
  expect(groups.every((g) => g >= 0)).toBe(true);
  expect(groups).toEqual([...groups].sort((a, b) => a - b));

  for (const p of placements) {
    expect(p.place.trim()).not.toBe('');
    expect(p.audience.trim()).not.toBe('');
    expect(p.wording.trim()).not.toBe('');
    // The pieces slide prints the restaurant's own placements, with the hook
    // as the line above the offer — a missing one would print a fallback that
    // contradicts the wording the owner just read on the placements slide.
    if (p.group === 'yours') expect(p.hook?.trim()).toBeTruthy();
  }
}

describe('prospect profiles', () => {
  it('are keyed by their own slug, in URL-safe form', () => {
    for (const [key, prospect] of Object.entries(PROSPECTS)) {
      expect(prospect.slug).toBe(key);
      expect(key).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('name a restaurant slug the pieces can build a signup URL from', () => {
    // The QR codes on the pieces slide are real — `/{restaurantSlug}/vip` —
    // so a slug with a stray character prints a code that opens a 404.
    for (const p of [...Object.values(PROSPECTS), GENERIC]) {
      expect(p.restaurantSlug).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('resolve by exact slug only, tolerating case and whitespace', () => {
    expect(resolveProspect(' LISAS ')?.name).toBe("Lisa's Family Pizzeria");
    // A display name is not a key — `?for=Lisa's` keeps the verbatim badge
    // behaviour and must never silently pick a profile.
    expect(resolveProspect("Lisa's")).toBeNull();
    expect(resolveProspect('')).toBeNull();
    expect(resolveProspect(null)).toBeNull();
    expect(resolveProspect(undefined)).toBeNull();
  });

  it('list placements with unique ascending tiers, grouped in order, fully worded', () => {
    const withPlacements = Object.values(PROSPECTS).filter((p) => p.placements);
    expect(withPlacements.length).toBeGreaterThan(0);
    for (const p of withPlacements) expectWellFormed(p.placements!);
  });

  it('highlight exactly one "you" row in a block, with sane Google figures', () => {
    const withBlock = Object.values(PROSPECTS).filter((p) => p.block);
    expect(withBlock.length).toBeGreaterThan(0);
    for (const p of withBlock) {
      expect(p.block!.filter((b) => b.you)).toHaveLength(1);
      for (const b of p.block!) {
        expect(b.rating).toBeGreaterThanOrEqual(0);
        expect(b.rating).toBeLessThanOrEqual(5);
        expect(b.reviews).toBeGreaterThan(0);
      }
    }
  });
});

describe('the generic placements', () => {
  it('are well formed and carry no traffic figures, since they name no street', () => {
    expectWellFormed(GENERIC_PLACEMENTS);
    expect(GENERIC_PLACEMENTS.every((p) => p.traffic === undefined)).toBe(true);
  });
});
