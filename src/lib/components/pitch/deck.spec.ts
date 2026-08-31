import { describe, expect, it } from 'vitest';
import { DECK, SLIDE_IDS, deckFor } from './deck';
import { DEFAULT_OFFER, type Prospect } from './prospects';

/**
 * Slide order and the one conditional slide, pinned without rendering: the
 * suite has no component harness, which is why `deck.ts` carries the metadata
 * and `slides.ts` only attaches components.
 *
 * The prospect here is a fixture rather than an entry from `PROSPECTS`, which
 * ships empty: the `when` gate is a property of the deck and has to stay tested
 * whether or not a real profile happens to be in the file this week.
 */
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
    // Ids are the hash anchors; labels key the progress dots in
    // pitch-controls, which throws on a duplicate key.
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
    // The deck is one light artefact (docs/decisions.md §48). It used to force
    // four slides onto the espresso band, and scrolling it flipped the room
    // between light and dark six times in twelve slides.
    // `deckFor(NAMED)` rather than `DECK`: the const literal's union has
    // members with no `class` at all, and the widened `DeckSlide[]` is the
    // shape the page actually renders. NAMED unlocks the one gated slide, so
    // this still covers every one of them.
    for (const slide of deckFor(NAMED)) {
      expect(slide.class ?? '').not.toContain('dark');
    }
  });
});
