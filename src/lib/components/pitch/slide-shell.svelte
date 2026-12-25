<script lang="ts">
  import type { Snippet } from 'svelte';
  import { reveal } from '#lib/attachments/reveal.js';
  import SlideEyebrow from './slide-eyebrow.svelte';

  /**
   * The frame every light slide is built in: the eyebrow at the top edge, the body filling
   * what is left. One title size for the whole deck, 64px at 1280 wide, whichever layout.
   */
  let {
    eyebrow,
    index,
    title,
    lede,
    points,
    aside,
    layout = 'stack',
    children,
  }: {
    eyebrow: string;
    /** 1-based position in the deck, drawn as the eyebrow's numeral. */
    index: number;
    title: Snippet;
    lede?: Snippet;
    /** A short list under the lede, each point on a charcoal dot. */
    points?: string[];
    /** Sits under the lede and the points, inside the header column. */
    aside?: Snippet;
    /** `split` puts the header beside the body; `stack` puts the body underneath. */
    layout?: 'stack' | 'split';
    children: Snippet;
  } = $props();
</script>

{#snippet header()}
  <h2
    {@attach reveal(80)}
    class="font-display text-[clamp(2.25rem,5vw,4rem)] leading-[0.9] text-balance"
  >
    {@render title()}
  </h2>
  {#if lede}
    <p
      {@attach reveal(160)}
      class="mt-5 max-w-[42ch] text-lg leading-normal text-pretty text-muted-foreground"
    >
      {@render lede()}
    </p>
  {/if}
  {#if points || aside}
    <div {@attach reveal(240)} class="mt-7">
      {#if points}
        <ul class="flex flex-col gap-3 text-muted-foreground">
          {#each points as point (point)}
            <li class="flex items-start gap-3">
              <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground"></span>
              <span>{point}</span>
            </li>
          {/each}
        </ul>
      {/if}
      {@render aside?.()}
    </div>
  {/if}
{/snippet}

<div
  class="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-6 py-10 sm:px-10 sm:py-12 lg:px-4"
>
  <SlideEyebrow {eyebrow} {index} />

  {#if layout === 'split'}
    <div class="grid flex-1 items-center gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
      <div class="max-w-xl">{@render header()}</div>
      <div class="relative">{@render children()}</div>
    </div>
  {:else}
    <div class="flex flex-1 flex-col justify-center">
      <div class="max-w-3xl">{@render header()}</div>
      <div class="relative mt-7">{@render children()}</div>
    </div>
  {/if}
</div>
