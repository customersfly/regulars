<script lang="ts">
  import { goto } from '$app/navigation';
  import { navigating } from '$app/state';
  import Seo from '#lib/components/seo.svelte';
  import PitchControls from '#lib/components/pitch/pitch-controls.svelte';
  import { isCharcoal } from '#lib/components/pitch/deck.js';
  import { slidesFor } from '#lib/components/pitch/slides.js';

  let { data } = $props();

  const slides = $derived(slidesFor(data.prospect));

  let current = $state(0);
  let navigated = $state(false);
  let sections: HTMLElement[] = [];

  function goTo(i: number) {
    const idx = Math.max(0, Math.min(slides.length - 1, i));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sections[idx]?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('input, textarea, select, [contenteditable]')) return;

    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) goTo(current + 1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) goTo(current - 1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(slides.length - 1);
    else return;
    e.preventDefault();
  }

  // The most-visible slide is `current`, and the URL hash follows it. Multiple thresholds
  // keep this right when a slide is taller than the viewport; reading `slides` re-creates
  // the observer for a new deck. The hash is written only on a change of slide, so a
  // deep link is never overwritten before the browser has scrolled to it.
  $effect(() => {
    const deck = slides;
    const ratios = new Map<Element, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratios.set(entry.target, entry.intersectionRatio);
        let best = Math.min(current, deck.length - 1);
        let bestRatio = 0;
        for (const [el, ratio] of ratios) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = sections.findIndex((section) => section === el);
          }
        }
        if (best === current) return;
        current = best;
        navigated = true;
        // A shallow navigation would abort one already under way (a link just tapped).
        if (!navigating.to) goto(`#${deck[best].id}`, { shallow: true, replace: true });
      },
      { threshold: [0.15, 0.35, 0.55, 0.75] }
    );
    for (const el of sections.slice(0, deck.length)) if (el) io.observe(el);
    return () => io.disconnect();
  });
</script>

<Seo
  title={data.prospect ? `Pitch for ${data.prospect.name}` : 'Pitch'}
  description="How CustomersFly brings new guests through your door, and back again."
  noindex
/>

<svelte:window {onkeydown} />

<!-- `light` pins the deck to the cream palette whatever theme the presenter is in; no slide
     forces `dark`. It wraps the fixed controls too, or they would keep the app's theme. -->
<div class="light">
  <div
    class="deck h-svh snap-y snap-mandatory overflow-y-auto overscroll-contain bg-background text-foreground"
  >
    {#each slides as slide, i (slide.id)}
      <section
        id={slide.id}
        bind:this={sections[i]}
        aria-label={slide.label}
        class={[
          'relative flex min-h-full snap-start snap-always flex-col justify-center overflow-hidden',
          slide.class
        ]}
      >
        <slide.component prospect={data.prospect} preparedFor={data.preparedFor} index={i + 1} />
      </section>
    {/each}
  </div>

  <PitchControls
    {current}
    labels={slides.map((s) => s.label)}
    {goTo}
    hintVisible={!navigated}
    onCharcoal={slides[current] ? isCharcoal(slides[current]) : false}
  />
</div>

<style>
  @media print {
    .deck {
      height: auto;
      overflow: visible;
      /* The opener and the closer are charcoal with near-white text. A printer
         that drops backgrounds by default would print those two slides white on
         white, and every lit tile as an empty box. The property inherits, so
         one declaration covers the whole deck. */
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .deck > section {
      min-height: auto;
      padding: 2rem 0;
      break-after: page;
    }
  }
</style>
