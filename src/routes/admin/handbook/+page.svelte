<script lang="ts">
  import HowItWorks from '$lib/components/admin/handbook/how-it-works.svelte';
  import Onboarding from '$lib/components/admin/handbook/onboarding.svelte';
  import OwnerDashboard from '$lib/components/admin/handbook/owner-dashboard.svelte';
  import RunningIt from '$lib/components/admin/handbook/running-it.svelte';
  import { HANDBOOK_SECTIONS } from '$lib/components/admin/handbook/sections';
  import { setHandbookActive } from '$lib/components/admin/handbook/step.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { rail } from '$lib/actions/rail';
  import { cn } from '$lib/utils';

  // The operator's manual. It has no load and must not gain one: the page most
  // likely to be opened while something is broken must not depend on the
  // database. Paths that need a restaurant id are written in `<code>`, never
  // as anchors.
  const SECTION_BODIES = [HowItWorks, Onboarding, OwnerDashboard, RunningIt];

  /** When the page was last walked against the product, not merely edited. */
  const reviewed = 'September 15, 2026';

  let activeId = $state<string>(HANDBOOK_SECTIONS[0].id);

  // Published to the steps, which light the chip of the one being read. A
  // getter, not the value: the context is read once, on mount.
  setHandbookActive({
    get id() {
      return activeId;
    }
  });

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
  class="-mx-4 mb-6 overflow-x-auto rail-fade px-4 py-1 lg:hidden"
>
  <div class="inline-flex gap-1 rounded-3xl bg-card p-1 shadow-hard">
    {#each HANDBOOK_SECTIONS as section (section.id)}
      {@const current = activeSection === section.id}
      <a
        href="#{section.id}"
        aria-current={current ? 'true' : undefined}
        class={cn(
          'rounded-lg px-4 py-2.5 text-[15px] whitespace-nowrap',
          current ? 'bg-foreground font-bold text-background' : 'font-medium'
        )}
      >
        {section.label}
      </a>
    {/each}
  </div>
</nav>

<div class="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
  <nav aria-label="Handbook contents" class="hidden lg:block">
    <ul class="sticky top-6 flex flex-col gap-2">
      {#each HANDBOOK_SECTIONS as section (section.id)}
        {@const Icon = section.icon}
        {@const current = activeSection === section.id}
        <li class="flex flex-col gap-1">
          <!-- The section being read is a card; the rest sit flat on the ground. -->
          <a
            href="#{section.id}"
            aria-current={current ? 'true' : undefined}
            class={cn(
              'flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm',
              current ? 'bg-card font-bold shadow-hard' : 'font-medium'
            )}
          >
            <Icon class="size-4 shrink-0" aria-hidden="true" />
            <span class="truncate">{section.label}</span>
          </a>

          <!-- Topics for the section being read only; all of them is twenty sticky rows. -->
          {#if current}
            <ul class="ml-[18px] flex flex-col">
              {#each section.topics as topic (topic.id)}
                {@const here = activeId === topic.id}
                <li>
                  <a
                    href="#{topic.id}"
                    aria-current={here ? 'true' : undefined}
                    class={cn(
                      'block border-l-2 px-2.5 py-1.5 text-[13px]',
                      here
                        ? 'border-primary text-foreground'
                        : 'border-border text-muted-foreground'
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

  <div class="flex max-w-[42rem] min-w-0 flex-col gap-14">
    {#each HANDBOOK_SECTIONS as section, i (section.id)}
      {@const Body = SECTION_BODIES[i]}
      <section id={section.id} data-handbook-anchor class="scroll-mt-24">
        <h2 class="font-display text-4xl">{section.title}</h2>
        <p class="mt-2.5 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
          {section.blurb}
        </p>
        <div class="body mt-7 text-base leading-relaxed">
          <Body />
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  /* Every list and link in the prose, set once here rather than repeated as
     classes on each of them in the section components. */
  .body :global(ul) {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin-inline-start: 1.25rem;
    list-style: disc;
  }

  .body :global(a) {
    font-weight: 500;
    text-decoration-line: underline;
    text-underline-offset: 4px;
  }
</style>
