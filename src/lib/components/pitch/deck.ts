import type { Prospect } from './prospects';

/**
 * The deck's slide metadata, kept apart from the components so the suite can
 * pin the order without importing a `.svelte` file; `slides.ts` attaches them.
 */
export interface DeckSlide {
  id: string;
  /** The dot's label; `pitch-controls` keys its list by this, so it must be unique. */
  label: string;
  /** Extra classes for the slide's <section>. */
  class?: string;
  /** Omit to always show. */
  when?: (prospect: Prospect | null) => boolean;
}

// A warm half-step off the cream; the deck's whole tonal range, since it is
// one light artefact and never forces the espresso band.
const WARM = 'bg-accent/50';

export const DECK = [
  { id: 'hello', label: 'CustomersFly' },
  { id: 'problem', label: 'The problem' },
  { id: 'sources', label: 'Where guests come from', class: WARM },
  // Only a prospect with competitor figures gets the comparison.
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
