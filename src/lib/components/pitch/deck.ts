import type { Prospect } from './prospects';

/**
 * The deck's slide metadata, kept apart from the components so it can be
 * unit-tested: the suite runs server-side only and never imports a `.svelte`
 * file, so which slides exist, in what order, and which ones a prospect
 * unlocks is pinned here, and `slides.ts` only attaches components.
 */
export interface DeckSlide {
  id: string;
  /** Shown as the dot's label; `pitch-controls` keys its list by this, so it must be unique. */
  label: string;
  /** Extra classes for the slide's <section> (e.g. forcing the dark espresso band). */
  class?: string;
  /** Omit to always show. */
  when?: (prospect: Prospect | null) => boolean;
}

/**
 * A warm tint, a shade off the cream background. It is the deck's whole tonal
 * range: the alternation used to be cream against a forced espresso band, and
 * scrolling it flipped the room between light and dark six times in twelve
 * slides. The deck is one light artefact now — see `docs/decisions.md` §48 —
 * and the rhythm is carried by this half-step and by the amber demo block.
 */
const WARM = 'bg-accent/50';

export const DECK = [
  { id: 'hello', label: 'CustomersFly' },
  { id: 'problem', label: 'The problem' },
  { id: 'sources', label: 'Where guests come from', class: WARM },
  // Only a prospect with competitor figures gets the comparison; a generic
  // deck has nobody to compare.
  { id: 'block', label: 'Your block', when: (p) => Boolean(p?.block?.length) },
  { id: 'loop', label: 'How it works' },
  { id: 'guest', label: 'What your guests see', class: WARM },
  { id: 'owner', label: 'What you see' },
  { id: 'placements', label: 'Where the codes go', class: WARM },
  { id: 'roi', label: 'What it earns' },
  { id: 'done-for-you', label: 'Done for you', class: WARM },
  { id: 'demo', label: 'Try it live' },
  { id: 'pieces', label: 'The pieces' },
  { id: 'ask', label: 'Next step' }
] as const satisfies readonly DeckSlide[];

export type SlideId = (typeof DECK)[number]['id'];

export const SLIDE_IDS: readonly SlideId[] = DECK.map((s) => s.id);

/** The slides a given deck shows, in order. */
export function deckFor(prospect: Prospect | null): DeckSlide[] {
  return DECK.filter((s) => !('when' in s) || s.when(prospect));
}
