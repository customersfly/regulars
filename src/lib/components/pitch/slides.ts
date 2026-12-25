import type { Component } from 'svelte';
import { brand } from '#lib/brand.js';
import SlideTitle from './slide-title.svelte';
import SlideProblem from './slide-problem.svelte';
import SlideSources from './slide-sources.svelte';
import SlideLoop from './slide-loop.svelte';
import SlideGuest from './slide-guest.svelte';
import SlideOwner from './slide-owner.svelte';
import SlidePlacements from './slide-placements.svelte';
import SlideWeRunIt from './slide-we-run-it.svelte';
import SlideDemo from './slide-demo.svelte';
import SlidePieces from './slide-pieces.svelte';
import SlideAsk from './slide-ask.svelte';

export interface PitchSlide {
  id: string;
  /** The dot's label; the controls key their list by it, so it must be unique. */
  label: string;
  /** Extra classes for the slide's <section>. */
  class?: string;
  /** Takes its 1-based position, drawn as the eyebrow's numeral. */
  component: Component<{ index: number }>;
}

// Two light grounds alternate so a run of slides does not read as one long one. Amber is the
// lamp, never a surface.
const CARD = 'bg-card';

// The opener and the closer only: charcoal with one flat amber disc. Not `dark`: the page
// pins the whole deck light.
const CHARCOAL = 'bg-foreground text-card';

export const SLIDES: PitchSlide[] = [
  { id: 'hello', label: brand.name, class: CHARCOAL, component: SlideTitle },
  { id: 'problem', label: 'The problem', component: SlideProblem },
  { id: 'sources', label: 'Where guests come from', class: CARD, component: SlideSources },
  { id: 'loop', label: 'How it works', component: SlideLoop },
  { id: 'guest', label: 'What your guests see', class: CARD, component: SlideGuest },
  { id: 'owner', label: 'What you see', component: SlideOwner },
  { id: 'placements', label: 'Where the codes go', class: CARD, component: SlidePlacements },
  { id: 'we-run-it', label: 'We run it', class: CARD, component: SlideWeRunIt },
  { id: 'demo', label: 'Try it live', component: SlideDemo },
  { id: 'pieces', label: 'The pieces', component: SlidePieces },
  { id: 'ask', label: 'Next step', class: CHARCOAL, component: SlideAsk },
];

/** Whether a slide is charcoal, so the fixed controls take the light half of the pair on it. */
export const isCharcoal = (slide: PitchSlide): boolean => slide.class === CHARCOAL;
