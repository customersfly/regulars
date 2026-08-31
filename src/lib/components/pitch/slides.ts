import type { Component } from 'svelte';
import { deckFor, type DeckSlide, type SlideId } from './deck';
import type { Prospect } from './prospects';
import SlideTitle from './slide-title.svelte';
import SlideProblem from './slide-problem.svelte';
import SlideSources from './slide-sources.svelte';
import SlideBlock from './slide-block.svelte';
import SlideLoop from './slide-loop.svelte';
import SlideGuest from './slide-guest.svelte';
import SlideOwner from './slide-owner.svelte';
import SlidePlacements from './slide-placements.svelte';
import SlideRoi from './slide-roi.svelte';
import SlideDoneForYou from './slide-done-for-you.svelte';
import SlideDemo from './slide-demo.svelte';
import SlidePieces from './slide-pieces.svelte';
import SlideAsk from './slide-ask.svelte';

/**
 * What every slide is handed. Slides that need nothing declare nothing; the
 * ones that personalise declare these as *optional* props — a component with
 * a required prop is not assignable to the plain `Component` type the registry
 * uses, and a prop-less slide is typed as taking no props at all.
 */
export interface SlideProps {
  prospect?: Prospect | null;
  /** The raw `?for=` value, for the title badge when it names no known prospect. */
  preparedFor?: string | null;
  /**
   * 1-based position in the deck *as rendered*, which is what the numbered
   * eyebrow draws. Passed down rather than written into each slide: a deck
   * without the prospect-only "your block" slide is one shorter from there on,
   * and a hardcoded numeral would disagree with the counter in the corner.
   */
  index?: number;
}

export interface PitchSlide extends DeckSlide {
  component: Component;
}

// Keyed by slide id so a slide added to `DECK` without a component fails the
// type-check rather than rendering nothing.
const COMPONENTS: Record<SlideId, Component> = {
  hello: SlideTitle,
  problem: SlideProblem,
  sources: SlideSources,
  block: SlideBlock,
  loop: SlideLoop,
  guest: SlideGuest,
  owner: SlideOwner,
  placements: SlidePlacements,
  roi: SlideRoi,
  'done-for-you': SlideDoneForYou,
  demo: SlideDemo,
  pieces: SlidePieces,
  ask: SlideAsk
};

export function slidesFor(prospect: Prospect | null): PitchSlide[] {
  return deckFor(prospect).map((s) => ({ ...s, component: COMPONENTS[s.id as SlideId] }));
}
