import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OFFER,
  GENERIC,
  GENERIC_PLACEMENTS,
  PROSPECTS,
  resolveProspect,
  type Placement,
  type Prospect
} from './prospects';

/**
 * The profiles are data the slides trust blindly, and the components have no
 * test harness, so the data's shape is pinned here. `PROSPECTS` ships empty,
 * so the rules are proved against a fixture too: a loop over an empty map
 * passes vacuously.
 */

const GROUP_ORDER = ['yours', 'neighbours', 'institutions'] as const;

const FIXTURE: Prospect = {
  slug: 'fixture',
  restaurantSlug: 'fixture-pizzeria',
  name: 'Fixture Pizzeria',
  shortName: 'Fixture',
  town: 'Somewhere, MA',
  offer: DEFAULT_OFFER,
  block: [
    { name: 'Rival Pizza', rating: 4.5, reviews: 300 },
    { name: 'Fixture Pizzeria', rating: 4.4, reviews: 200, you: true }
  ],
  placements: GENERIC_PLACEMENTS
};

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
    // The pieces slide prints the hook above the offer; a missing one prints a fallback.
    if (p.group === 'yours') expect(p.hook?.trim()).toBeTruthy();
  }
}

function expectSaneBlock(prospect: Prospect) {
  expect(prospect.block!.filter((b) => b.you)).toHaveLength(1);
  for (const b of prospect.block!) {
    expect(b.rating).toBeGreaterThanOrEqual(0);
    expect(b.rating).toBeLessThanOrEqual(5);
    expect(b.reviews).toBeGreaterThan(0);
  }
}

describe('prospect profiles', () => {
  it('are keyed by their own slug, in URL-safe form', () => {
    // The fixture too: the suite fails a test that asserts nothing.
    for (const map of [PROSPECTS, { [FIXTURE.slug]: FIXTURE }]) {
      for (const [key, prospect] of Object.entries(map)) {
        expect(prospect.slug).toBe(key);
        expect(key).toMatch(/^[a-z0-9-]+$/);
      }
    }
  });

  it('name a restaurant slug the pieces can build a signup URL from', () => {
    // The QR codes on the pieces slide are real; a stray character prints a code that opens a 404.
    for (const p of [...Object.values(PROSPECTS), GENERIC]) {
      expect(p.restaurantSlug).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('resolve by exact slug only, tolerating case and whitespace', () => {
    expect(resolveProspect(' NOBODY ')).toBeNull();
    // A display name is not a key and must never silently pick a profile.
    expect(resolveProspect('Corner Pizza')).toBeNull();
    expect(resolveProspect('')).toBeNull();
    expect(resolveProspect(null)).toBeNull();
    expect(resolveProspect(undefined)).toBeNull();
  });

  it('list placements with unique ascending tiers, grouped in order, fully worded', () => {
    expectWellFormed(FIXTURE.placements!);
    for (const p of Object.values(PROSPECTS).filter((p) => p.placements)) {
      expectWellFormed(p.placements!);
    }
  });

  it('highlight exactly one "you" row in a block, with sane Google figures', () => {
    expectSaneBlock(FIXTURE);
    for (const p of Object.values(PROSPECTS).filter((p) => p.block)) expectSaneBlock(p);
  });
});

describe('the generic placements', () => {
  it('are well formed and carry no traffic figures, since they name no street', () => {
    expectWellFormed(GENERIC_PLACEMENTS);
    expect(GENERIC_PLACEMENTS.every((p) => p.traffic === undefined)).toBe(true);
  });
});
