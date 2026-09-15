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

  // The operator's manual. It has no load and must not gain one: the page most
  // likely to be opened while something is broken must not depend on the
  // database (docs/decisions.md, "The handbook page has no load"). Paths that
  // need a restaurant id are written in `<code>`, never as anchors.
  const SECTION_BODIES = [HowItWorks, Onboarding, OwnerDashboard, RunningIt];

  /** When the page was last walked against the product, not merely edited. */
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

  // Scroll-spy over every anchor, on a rAF-throttled scroll listener rather
  // than an IntersectionObserver: sections are thousands of pixels tall, and a
  // short heading can cross the whole band between two frames without a callback.
  $effect(() => {
    const anchors = Array.from(document.querySelectorAll<HTMLElement>('[data-handbook-anchor]'));
    if (anchors.length === 0) return;

    let frame = 0;

    function recompute() {
      frame = 0;
      // The last anchor to have passed under the band.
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

<!-- Below `lg` the column is hidden and this strip stands in; `rail` keeps the
     current section in view as the scroll-spy moves it. -->
<nav
  use:rail
  aria-label="Handbook sections"
  class="-mx-4 mb-6 overflow-x-auto rail-fade px-4 lg:hidden"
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

          <!-- Topics for the section being read only; all of them is twenty sticky rows. -->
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
