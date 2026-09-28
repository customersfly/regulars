import type { Prospect } from './prospects';

/**
 * The deck's slide metadata, kept apart from the components so the suite can
 * pin the order without importing a `.svelte` file; `slides.ts` attaches them.
 */
export interface DeckSlide<Id extends string = string> {
  id: Id;
  /** The dot's label; `pitch-controls` keys its list by this, so it must be unique. */
  label: string;
  /** Extra classes for the slide's <section>. */
  class?: string;
  /** Omit to always show. */
  when?: (prospect: Prospect | null) => boolean;
}

// The deck alternates two grounds so a run of light slides does not read as one
// long slide: the warm grey the page already sits on, and the near-white card
// colour. There is no amber tint: amber is the lamp, never a surface.
const CARD = 'bg-card';

// The opener and the closer, and nothing else: charcoal with a single flat
// amber disc. Not `dark`: the whole deck is pinned light by the page's `.light` wrapper.
const CHARCOAL = 'bg-foreground text-card';

export const DECK = [
  { id: 'hello', label: 'CustomersFly', class: CHARCOAL },
  { id: 'problem', label: 'The problem' },
  { id: 'sources', label: 'Where guests come from', class: CARD },
  // Only a prospect with competitor figures gets the comparison.
  { id: 'block', label: 'Your block', when: (p) => Boolean(p?.block?.length) },
  { id: 'loop', label: 'How it works' },
  { id: 'guest', label: 'What your guests see', class: CARD },
  { id: 'owner', label: 'What you see' },
  { id: 'placements', label: 'Where the codes go', class: CARD },
  { id: 'done-for-you', label: 'Done for you', class: CARD },
  { id: 'demo', label: 'Try it live' },
  { id: 'pieces', label: 'The pieces' },
  { id: 'ask', label: 'Next step', class: CHARCOAL }
] as const satisfies readonly DeckSlide[];

export type SlideId = (typeof DECK)[number]['id'];

/** Whether a slide is one of the two charcoal ones, so the fixed controls can read on it. */
export const isCharcoal = (slide: DeckSlide): boolean => slide.class === CHARCOAL;

/** The slides a given deck shows, in order. */
export function deckFor(prospect: Prospect | null): DeckSlide<SlideId>[] {
  return DECK.filter((s) => !('when' in s) || s.when(prospect));
}
