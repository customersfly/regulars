<script lang="ts">
  import { goto } from '$app/navigation';
  import { navigating } from '$app/state';
  import { brand } from '#lib/brand.js';
  import Seo from '#lib/components/seo.svelte';
  import PitchControls from '#lib/components/pitch/pitch-controls.svelte';
  import { SLIDES, isCharcoal } from '#lib/components/pitch/slides.js';

  let current = $state(0);
  let navigated = $state(false);
  const sections: HTMLElement[] = [];

  function goTo(i: number) {
    const index = Math.max(0, Math.min(SLIDES.length - 1, i));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sections[index]?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable]')) return;

    // Space presses a focused button.
    if (event.key === ' ' && target?.closest('button')) return;

    if (event.key === ' ') goTo(current + (event.shiftKey ? -1 : 1));
    else if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(event.key)) goTo(current + 1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) goTo(current - 1);
    else if (event.key === 'Home') goTo(0);
    else if (event.key === 'End') goTo(SLIDES.length - 1);
    else return;
    event.preventDefault();
  }

  // The most visible slide is `current` and the URL hash follows it. Several thresholds keep
  // this right when a slide is taller than the window. The hash is written only on a change
  // of slide, so a deep link is never overwritten before the browser has scrolled to it.
  $effect(() => {
    const ratios = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratios.set(entry.target, entry.intersectionRatio);
        let best = current;
        let bestRatio = 0;
        for (const [element, ratio] of ratios) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = sections.indexOf(element as HTMLElement);
          }
        }
        if (best === current || best < 0) return;
        current = best;
        navigated = true;
        // A shallow navigation would abort one already under way (a link just tapped).
        if (!navigating.to) goto(`#${SLIDES[best].id}`, { shallow: true, replace: true });
      },
      { threshold: [0.15, 0.35, 0.55, 0.75] },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  });
</script>

<Seo
  title="Pitch"
  description="How {brand.name} brings new guests through your door, and back again."
  noindex
/>

<svelte:window {onkeydown} />

<!-- `light` pins the deck to the cream palette whatever theme the presenter is in. It wraps
     the fixed controls too, or they would keep the app's theme. -->
<div class="light">
  <div
    class="deck h-svh snap-y snap-mandatory overflow-y-auto overscroll-contain bg-background text-foreground"
  >
    {#each SLIDES as slide, i (slide.id)}
      <section
        id={slide.id}
        bind:this={sections[i]}
        aria-label={slide.label}
        class={[
          'relative flex min-h-full snap-start snap-always flex-col justify-center overflow-hidden',
          slide.class,
        ]}
      >
        <slide.component index={i + 1} />
      </section>
    {/each}
  </div>

  <PitchControls
    {current}
    labels={SLIDES.map((slide) => slide.label)}
    {goTo}
    hintVisible={!navigated}
    onCharcoal={isCharcoal(SLIDES[current])}
  />
</div>

<style>
  @media print {
    .deck {
      height: auto;
      overflow: visible;
      /* The charcoal opener and closer would print white on white, and every lit tile as an
         empty box, on a printer that drops backgrounds. The property inherits. */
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
