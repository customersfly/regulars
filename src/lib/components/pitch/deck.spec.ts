import { describe, expect, it } from 'vitest';
import { DECK, SLIDE_IDS, deckFor } from './deck';
import { PROSPECTS } from './prospects';

/**
 * Slide order and the one conditional slide, pinned without rendering: the
 * suite has no component harness, which is why `deck.ts` carries the metadata
 * and `slides.ts` only attaches components.
 */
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
    const ids = deckFor(PROSPECTS.lisas).map((s) => s.id);
    expect(ids).toEqual(DECK.map((s) => s.id));
    expect(ids[ids.indexOf('sources') + 1]).toBe('block');
  });

  it('drops "your block" for a prospect without block figures', () => {
    const ids = deckFor({ ...PROSPECTS.lisas, block: undefined }).map((s) => s.id);
    expect(ids).not.toContain('block');
    expect(deckFor({ ...PROSPECTS.lisas, block: [] }).map((s) => s.id)).not.toContain('block');
  });
});
