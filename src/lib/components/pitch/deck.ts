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

// The deck alternates two grounds so a run of light slides does not read as one
// long slide: the warm grey the page already sits on, and the near-white card
// colour. There is no amber tint: amber is the lamp, never a surface.
const WARM = 'bg-card';

// The opener and the closer, and nothing else: charcoal with a single flat
// amber disc. Not `dark` — the deck is pinned light and `deck.spec.ts` says so.
const CHARCOAL = 'bg-foreground text-card';

export const DECK = [
  { id: 'hello', label: 'CustomersFly', class: CHARCOAL },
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
  { id: 'ask', label: 'Next step', class: CHARCOAL }
] as const satisfies readonly DeckSlide[];

export type SlideId = (typeof DECK)[number]['id'];

export const SLIDE_IDS: readonly SlideId[] = DECK.map((s) => s.id);

/** The slides a given deck shows, in order. */
export function deckFor(prospect: Prospect | null): DeckSlide[] {
  return DECK.filter((s) => !('when' in s) || s.when(prospect));
}
