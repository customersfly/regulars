<script lang="ts">
  import HowItWorks from '$lib/components/admin/handbook/how-it-works.svelte';
  import Onboarding from '$lib/components/admin/handbook/onboarding.svelte';
  import OwnerDashboard from '$lib/components/admin/handbook/owner-dashboard.svelte';
  import RunningIt from '$lib/components/admin/handbook/running-it.svelte';
  import { HANDBOOK_SECTIONS } from '$lib/components/admin/handbook/sections';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { rail } from '$lib/actions/rail';
  import { cn } from '$lib/utils';

  /**
   * The operator's manual, inside the console it describes.
   *
   * A console-level page rather than one of a restaurant's, because everything
   * on it is true of the product rather than of a row — which is the placement
   * decisions.md §44 names in advance. It has **no load and must not gain
   * one**: nothing here comes from a query, and the page most likely to be
   * opened while something is broken is the worst one to make depend on the
   * database.
   *
   * Same reason it carries no restaurant-specific links. A path that needs an
   * id is written as a path in `<code>`, never as an anchor — a sample id is a
   * link that dies with that restaurant.
   *
   * This file holds the shell alone. Each section's prose is its own component
   * so that a change to one fact lands in the smallest file holding it; see
   * AGENTS.md, "The handbook", for the obligation that makes that matter.
   */
  const SECTION_BODIES = [HowItWorks, Onboarding, OwnerDashboard, RunningIt];

  /**
   * When the page was last walked against the product rather than merely
   * edited. It moves when a section has actually been checked, which is what
   * makes it worth printing.
   */
  const reviewed = 'September 14, 2026';

  let activeId = $state<string>(HANDBOOK_SECTIONS[0].id);

  /** Every anchor on the page → the section whose rail row it lights. */
  const SECTION_OF = new Map<string, string>(
    HANDBOOK_SECTIONS.flatMap((section) => [
      [section.id, section.id] as const,
      ...section.topics.map((topic) => [topic.id, section.id] as const)
    ])
  );
  let activeSection = $derived(SECTION_OF.get(activeId) ?? HANDBOOK_SECTIONS[0].id);

  /**
   * Where the reader is, at heading granularity.
   *
   * It shares the settings rail's one load-bearing idea — the answer is read
   * off *every* anchor at once rather than tracked incrementally, which is the
   * only way to be right when two are on screen together — and deliberately
   * not its mechanism. `/admin/restaurants/[id]` is driven by an
   * `IntersectionObserver` over its sections, and an observer cannot do the
   * job here, in both directions at once:
   *
   * - Observing the four **sections** misses everything that happens inside
   *   one. They are thousands of pixels tall, so a reader moving from the
   *   first topic to the last crosses no boundary, fires no callback, and
   *   leaves the topic row pointing at where they started.
   * - Observing the **headings** misses the jumps. A heading is short enough
   *   to cross the whole observation band between two frames with its ratio
   *   never leaving 0, which is no state change and so no callback — exactly
   *   what a rail click or a fast flick does.
   *
   * A scroll listener has neither hole, and rAF-throttled it costs a couple
   * of dozen rect reads per frame on a page that is doing nothing else. That
   * difference is also why these two rails are not one component: they are not
   * an abstraction waiting to be found, they are a short page and a long one.
   */
  $effect(() => {
    const anchors = Array.from(document.querySelectorAll<HTMLElement>('[data-handbook-anchor]'));
    if (anchors.length === 0) return;

    let frame = 0;

    function recompute() {
      frame = 0;
      // The last anchor to have passed under the band — its heading is the one
      // whose prose fills the screen.
      let current = anchors[0].id;
      for (const anchor of anchors) {
        if (anchor.getBoundingClientRect().top <= 140) current = anchor.id;
      }
      activeId = current;
    }

    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(recompute);
    }

    // Once up front: the page can be opened on a `#hash` already scrolled.
    recompute();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  });
</script>

<Seo title="Handbook" description="How CustomersFly works, and how to run it." noindex />

<SectionHeading title="Handbook">
  {#snippet description()}
    How the product works, how a restaurant gets onto it, and what running it involves. Last walked
    against the product on {reviewed}.
  {/snippet}
</SectionHeading>

<!-- Below `lg` the rail is hidden, and a reference this long cannot simply lose
     its contents the way the settings form does — the strip is the console
     band's own idiom, so it reads as part of the surface rather than as a
     second navigation language. -->
<!-- `rail` keeps the section being read in view as the scroll-spy moves it,
     which is why the strip's links now carry `aria-current` like the column's. -->
<nav
  use:rail
  aria-label="Handbook sections"
  class="rail-fade -mx-4 mb-6 overflow-x-auto px-4 lg:hidden"
>
  <div class="inline-flex gap-1 rounded-full border bg-background/70 p-1">
    {#each HANDBOOK_SECTIONS as section (section.id)}
      {@const current = activeSection === section.id}
      <a
        href="#{section.id}"
        aria-current={current ? 'true' : undefined}
        class={cn(
          'rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
          current
            ? 'bg-foreground text-background shadow-sm'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        )}
      >
        {section.label}
      </a>
    {/each}
  </div>
</nav>

<div class="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
  <nav aria-label="Handbook contents" class="hidden lg:block">
    <ul class="sticky top-6 flex flex-col gap-0.5">
      {#each HANDBOOK_SECTIONS as section (section.id)}
        {@const Icon = section.icon}
        {@const current = activeSection === section.id}
        <li>
          <a
            href="#{section.id}"
            aria-current={current ? 'true' : undefined}
            class={cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
              current
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            <Icon class="size-4 shrink-0" />
            <span class="truncate">{section.label}</span>
          </a>

          <!-- Only the section being read. Every topic at once is twenty rows in
               a sticky column, which is a rail nobody reaches the bottom of;
               four rows alone cannot answer "where is the bit about the slug?",
               which is the only question anyone brings to a handbook. -->
          {#if current}
            <ul class="my-1 ml-4 flex flex-col gap-0.5 border-l pl-3">
              {#each section.topics as topic (topic.id)}
                <li>
                  <a
                    href="#{topic.id}"
                    aria-current={activeId === topic.id ? 'true' : undefined}
                    class={cn(
                      'block rounded-md px-2 py-1 text-xs transition-colors',
                      activeId === topic.id
                        ? 'font-medium text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {topic.label}
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  </nav>

  <div class="flex min-w-0 flex-col gap-12">
    {#each HANDBOOK_SECTIONS as section, i (section.id)}
      {@const Body = SECTION_BODIES[i]}
      <!-- Not a card. On this console a card holds a unit of interaction; four
           essays in four cards makes the border mean nothing. -->
      <section id={section.id} data-handbook-anchor class="scroll-mt-24 text-foreground/90">
        <h3 class="font-display text-xl font-semibold tracking-tight">{section.title}</h3>
        <p class="mt-1 max-w-prose text-sm text-muted-foreground">{section.blurb}</p>
        <div class="mt-6 max-w-prose">
          <Body />
        </div>
      </section>
    {/each}
  </div>
</div>
