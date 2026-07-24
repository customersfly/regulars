import type { Component } from 'svelte';
import SlideTitle from './slide-title.svelte';
import SlideProblem from './slide-problem.svelte';
import SlideLoop from './slide-loop.svelte';
import SlideGuest from './slide-guest.svelte';
import SlideOwner from './slide-owner.svelte';
import SlideRoi from './slide-roi.svelte';
import SlideDoneForYou from './slide-done-for-you.svelte';
import SlideDemo from './slide-demo.svelte';
import SlideAsk from './slide-ask.svelte';

export interface PitchSlide {
  id: string;
  label: string;
  component: Component;
  /** Extra classes for the slide's <section> (e.g. forcing the dark espresso band). */
  class?: string;
}

export const slides: PitchSlide[] = [
  { id: 'hello', label: 'CustomersFly', component: SlideTitle },
  { id: 'problem', label: 'The problem', component: SlideProblem },
  { id: 'loop', label: 'How it works', component: SlideLoop },
  { id: 'guest', label: 'What your guests see', component: SlideGuest },
  {
    id: 'owner',
    label: 'What you see',
    component: SlideOwner,
    class: 'dark bg-background text-foreground'
  },
  { id: 'roi', label: 'What it earns', component: SlideRoi },
  { id: 'done-for-you', label: 'Done for you', component: SlideDoneForYou },
  { id: 'demo', label: 'Try it live', component: SlideDemo },
  { id: 'ask', label: 'Next step', component: SlideAsk }
];
