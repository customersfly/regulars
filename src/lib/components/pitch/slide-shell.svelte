<script lang="ts">
  import type { Snippet } from 'svelte';
  import { reveal } from '$lib/actions/reveal';
  import SlideEyebrow from './slide-eyebrow.svelte';

  // The frame every non-bespoke slide is built in. The opener and the closer
  // are full-bleed charcoal and deliberately do not use it, but they draw the
  // same eyebrow row through `slide-eyebrow`.
  interface Props {
    eyebrow: string;
    /** 1-based position in the deck, drawn as the eyebrow's numeral. */
    index: number;
    title: Snippet;
    lede?: Snippet;
    /** Sits under the lede, inside the header column. */
    aside?: Snippet;
    /** `split` puts the header beside the body; `stack` puts the body underneath. */
    layout?: 'stack' | 'split';
    children: Snippet;
  }

  let { eyebrow, index, title, lede, aside, layout = 'stack', children }: Props = $props();
  // The split layout's header column is about half as wide, so it takes the
  // smaller scale: 64px against the stacked 72px, as the mock sets them.
  const headingScale = $derived(
    layout === 'split' ? 'text-[clamp(2.25rem,5vw,4rem)]' : 'text-[clamp(2.4rem,5.6vw,4.5rem)]'
  );
</script>

{#snippet header()}
  <h2 use:reveal={80} class={['font-display leading-[0.9] text-balance', headingScale]}>
    {@render title()}
  </h2>
  {#if lede}
    <p
      use:reveal={160}
      class="mt-5 max-w-[42ch] text-lg leading-[1.5] text-pretty text-muted-foreground"
    >
      {@render lede()}
    </p>
  {/if}
  {#if aside}
    <div use:reveal={240} class="mt-7">{@render aside()}</div>
  {/if}
{/snippet}

<!-- The slide is a fixed frame: the eyebrow sits at the top edge, the body fills
     what is left and centres in it. Same geometry as the 1280x720 mock. -->
<div
  class="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-7 px-6 py-12 sm:px-10 sm:py-14 lg:px-4"
>
  <SlideEyebrow {eyebrow} {index} />

  {#if layout === 'split'}
    <div class="grid flex-1 items-center gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 xl:gap-[3rem]">
      <div class="max-w-xl">{@render header()}</div>
      <div class="relative">{@render children()}</div>
    </div>
  {:else}
    <div class="flex flex-1 flex-col justify-center">
      <div class="max-w-3xl">{@render header()}</div>
      <div class="relative mt-9">{@render children()}</div>
    </div>
  {/if}
</div>
