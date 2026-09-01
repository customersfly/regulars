<script lang="ts">
  import { replaceState } from '$app/navigation';
  import Seo from '$lib/components/seo.svelte';
  import PitchControls from '$lib/components/pitch/pitch-controls.svelte';
  import { slidesFor } from '$lib/components/pitch/slides';

  let { data } = $props();

  // Which slides exist depends on the prospect: a known one unlocks the
  // comparison slide. Resolved once in the load, derived once here.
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
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable]')) return;

    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) goTo(current + 1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) goTo(current - 1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(slides.length - 1);
    else return;
    e.preventDefault();
  }

  // The most-visible slide is `current` — one source of truth for keyboard,
  // swipe, scrollbar, and hash-anchor entry. Multiple thresholds keep this
  // correct even when a slide is taller than the viewport on small screens.
  // Reads `slides` so a different deck (a client-side `?for=` change) gets a
  // fresh observer over its own sections rather than the previous deck's.
  $effect(() => {
    const count = slides.length;
    const ratios = new Map<Element, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratios.set(entry.target, entry.intersectionRatio);
        let best = Math.min(current, count - 1);
        let bestRatio = 0;
        for (const [el, ratio] of ratios) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = sections.indexOf(el as HTMLElement);
          }
        }
        current = best;
        if (best > 0) navigated = true;
      },
      { threshold: [0.15, 0.35, 0.55, 0.75] }
    );
    for (const el of sections.slice(0, count)) if (el) io.observe(el);
    return () => io.disconnect();
  });

  // Keep the URL hash on the current slide so a reload or shared link resumes
  // the deck in place. replaceState avoids piling up history entries. The mount
  // run is skipped: the router isn't initialized yet, and it would clobber a
  // deep-linked hash before the observer has caught up.
  let hashSyncReady = false;
  $effect(() => {
    const hash = `#${slides[Math.min(current, slides.length - 1)].id}`;
    if (!hashSyncReady) {
      hashSyncReady = true;
      return;
    }
    if (location.hash !== hash) replaceState(hash, {});
  });
</script>

<Seo
  title={data.prospect ? `Pitch for ${data.prospect.name}` : 'Pitch'}
  description="How CustomersFly brings new guests through your door — and back again."
  noindex
/>

<svelte:window {onkeydown} />

<!-- `light` pins the deck to the cream palette whatever theme the presenter's
     browser is in; the slides that want the espresso band carry `dark`
     themselves (see `ESPRESSO` in deck.ts) and win by proximity. Without it the
     deck's alternation disappears the moment the laptop is in dark mode.
     It wraps the controls as well as the slides — they are fixed, so they sit
     outside the scroll container and would otherwise be the one part of the
     deck still wearing the app's theme. -->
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

  <PitchControls {current} labels={slides.map((s) => s.label)} {goTo} hintVisible={!navigated} />
</div>

<style>
  @media print {
    .deck {
      height: auto;
      overflow: visible;
    }
    .deck > section {
      min-height: auto;
      padding: 2rem 0;
      break-after: page;
    }
  }
</style>
