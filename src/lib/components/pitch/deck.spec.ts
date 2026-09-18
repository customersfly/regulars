import { describe, expect, it } from 'vitest';
import { DECK, SLIDE_IDS, deckFor } from './deck';
import { DEFAULT_OFFER, type Prospect } from './prospects';

// A fixture rather than an entry from `PROSPECTS`, which ships empty: the
// `when` gate has to stay tested whether or not a real profile is in the file.
const NAMED: Prospect = {
  slug: 'fixture',
  restaurantSlug: 'fixture-pizzeria',
  name: 'Fixture Pizzeria',
  shortName: 'Fixture',
  town: 'Somewhere, MA',
  offer: DEFAULT_OFFER,
  block: [
    { name: 'Rival Pizza', rating: 4.5, reviews: 300 },
    { name: 'Fixture Pizzeria', rating: 4.4, reviews: 200, you: true }
  ]
};

describe('the deck', () => {
  it('has unique ids and unique labels', () => {
    // Labels key the progress dots in pitch-controls, which throws on a duplicate key.
    const ids = DECK.map((s) => s.id);
    const labels = DECK.map((s) => s.label);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(labels).size).toBe(labels.length);
    expect(SLIDE_IDS).toEqual(ids);
  });

  it('shows every slide but "your block" when nobody is named', () => {
    const ids = deckFor(null).map((s) => s.id);
    expect(ids).toEqual(DECK.map((s) => s.id).filter((id) => id !== 'block'));
    expect(ids).toEqual(expect.arrayContaining(['sources', 'placements', 'pieces']));
  });

  it('adds "your block" right after the sources slide for a prospect with competitors', () => {
    const ids = deckFor(NAMED).map((s) => s.id);
    expect(ids).toEqual(DECK.map((s) => s.id));
    expect(ids[ids.indexOf('sources') + 1]).toBe('block');
  });

  it('drops "your block" for a prospect without block figures', () => {
    const ids = deckFor({ ...NAMED, block: undefined }).map((s) => s.id);
    expect(ids).not.toContain('block');
    expect(deckFor({ ...NAMED, block: [] }).map((s) => s.id)).not.toContain('block');
  });

  it('keeps every slide light', () => {
    // `deckFor(NAMED)` rather than `DECK`: the widened `DeckSlide[]` is what the
    // page renders, and NAMED unlocks the one gated slide. The charcoal slides
    // are a ground, not a theme: no slide may force the dark palette, because
    // the whole deck is pinned light by the `.light` wrapper.
    for (const slide of deckFor(NAMED)) {
      expect(slide.class ?? '').not.toContain('dark');
    }
  });

  it('puts the opener and the closer, and only those, on charcoal', () => {
    const charcoal = deckFor(NAMED)
      .filter((s) => (s.class ?? '').includes('bg-foreground'))
      .map((s) => s.id);
    expect(charcoal).toEqual(['hello', 'ask']);
  });
});
