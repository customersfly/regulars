<script lang="ts">
  import { HANDBOOK_SECTIONS } from '#lib/components/admin/handbook/sections.js';
  import { setHandbookActive } from '#lib/components/admin/handbook/step.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import TabRail from '#lib/components/tab-rail.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { cn } from '#lib/utils.js';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  // The operator's manual. It has no load and must not gain one: the page most
  // likely to be opened while something is broken must not depend on the
  // database. Paths that need a restaurant id are written in `<code>`, never
  // as anchors.

  /** When the page was last walked against the product, not merely edited. */
  const reviewed = 'September 27, 2026';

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
  let reading = $derived(
    HANDBOOK_SECTIONS.find((section) => section.id === activeSection) ?? HANDBOOK_SECTIONS[0]
  );

  // Below `lg`: the bar that stays under the site header, and its topic list.
  let phoneBar = $state<HTMLElement | null>(null);
  let topicsOpen = $state(false);

  // Scroll-spy over every anchor, on a rAF-throttled scroll listener rather
  // than an IntersectionObserver: sections are thousands of pixels tall, and a
  // short heading can cross the whole band between two frames without a callback.
  $effect(() => {
    const anchors = Array.from(document.querySelectorAll<HTMLElement>('[data-handbook-anchor]'));
    if (anchors.length === 0) return;

    let frame = 0;

    function recompute() {
      frame = 0;
      // The band sits under whatever stays on top: the site header, and below
      // `lg` the sticky contents bar too (hidden, it measures nothing).
      const band = Math.max(140, (phoneBar?.getBoundingClientRect().bottom ?? 0) + 24);
      // The last anchor to have passed under the band.
      let current = anchors[0].id;
      for (const anchor of anchors) {
        if (anchor.getBoundingClientRect().top <= band) current = anchor.id;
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

<SectionHeading title="Handbook" level={1}>
  {#snippet description()}
    How the product works, how a restaurant gets onto it, and what running it involves. Last walked
    against the product on {reviewed}.
  {/snippet}
</SectionHeading>

<!-- Below `lg` the column is hidden and this bar stands in, and stays: it sits
     under the site header for the whole of a very long page. The rail names the
     sections; "On this page" opens the current one's topics. `rail` keeps the
     current section in view as the scroll-spy moves it. -->
<div
  bind:this={phoneBar}
  class="sticky top-17 z-10 -mx-4 mb-6 bg-background px-4 pt-2 pb-2 sm:-mx-6 sm:px-6 lg:hidden"
>
  <TabRail
    label="Handbook sections"
    tabs={HANDBOOK_SECTIONS.map((section) => ({
      href: `#${section.id}`,
      label: section.title,
      current: activeSection === section.id
    }))}
    currentAs="true"
    class="py-1"
  />
  <details bind:open={topicsOpen} class="group mt-2">
    <summary
      class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-1 text-sm font-bold [&::-webkit-details-marker]:hidden"
    >
      <ChevronDownIcon
        class="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      />
      On this page
      <span class="min-w-0 truncate font-normal text-muted-foreground">· {reading.title}</span>
    </summary>
    <ul class="mt-1 flex max-h-[50svh] flex-col overflow-y-auto rounded-xl bg-card p-1.5">
      {#each reading.topics as topic (topic.id)}
        <li>
          <a
            href="#{topic.id}"
            aria-current={activeId === topic.id ? 'true' : undefined}
            onclick={() => (topicsOpen = false)}
            class={cn(
              'flex min-h-11 items-center rounded-lg px-3 text-sm',
              activeId === topic.id ? 'font-bold' : 'text-muted-foreground'
            )}
          >
            {topic.title}
          </a>
        </li>
      {/each}
    </ul>
  </details>
</div>

<div class="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
  <nav aria-label="Handbook contents" class="hidden lg:block">
    <ul class="sticky top-24 flex flex-col gap-2">
      {#each HANDBOOK_SECTIONS as section (section.id)}
        {@const Icon = section.icon}
        {@const current = activeSection === section.id}
        <li class="flex flex-col gap-1">
          <!-- The section being read is a card; the rest sit flat on the ground. -->
          <a
            href="#{section.id}"
            aria-current={current ? 'true' : undefined}
            class={cn(
              'flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm',
              current ? 'bg-card font-bold shadow-hard' : 'font-medium'
            )}
          >
            <Icon class="size-4 shrink-0" aria-hidden="true" />
            <span class="truncate">{section.title}</span>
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
                      'block border-l-2 px-2.5 py-1.5 text-caption',
                      here
                        ? 'border-primary text-foreground'
                        : 'border-border text-muted-foreground'
                    )}
                  >
                    {topic.title}
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  </nav>

  <!-- 38rem: about 70 characters of body type, a reading measure. -->
  <div class="flex max-w-[38rem] min-w-0 flex-col gap-14">
    {#each HANDBOOK_SECTIONS as section (section.id)}
      {@const Body = section.body}
      <section id={section.id} data-handbook-anchor class="max-lg:scroll-mt-28">
        <!-- Below the page's title in size: the scale runs page, section, topic. -->
        <h2 class="font-display text-2xl text-balance">{section.title}</h2>
        <p class="mt-2 text-small leading-relaxed text-pretty text-muted-foreground">
          {section.blurb}
        </p>
        <div class="body mt-6 text-base leading-relaxed">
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
