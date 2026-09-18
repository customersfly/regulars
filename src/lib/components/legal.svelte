<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * The shape both legal pages are set in: the title and the section list held
   * in a sticky column, the prose in a reading measure beside it. `sections` is
   * the contract between the list and the body, so a heading added below must
   * be added here with the same id or it will not be reachable from the list.
   */
  let {
    title,
    updated,
    sections,
    children
  }: {
    title: string;
    updated: string;
    sections: { id: string; title: string }[];
    children: Snippet;
  } = $props();

  // Before the observer has spoken the first section is the current one, which
  // is what the list shows on the server and for the first paint.
  let seen = $state('');
  let current = $derived(seen || (sections[0]?.id ?? ''));

  // The same thin band the header's scroll-spy uses, so at most one section is
  // ever intersecting and the list never flickers between two.
  $effect(() => {
    const nodes = sections
      .map(({ id }) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (!nodes.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) seen = entry.target.id;
      },
      { rootMargin: '-20% 0px -70% 0px' }
    );
    for (const section of nodes) observer.observe(section);
    return () => observer.disconnect();
  });
</script>

<article
  class="mx-auto grid w-full max-w-6xl gap-10 px-6 pt-8 pb-16 sm:pb-20 lg:grid-cols-[16.25rem_minmax(0,40rem)] lg:gap-16"
>
  <div class="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start">
    <h1 class="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[0.9] text-balance">
      {title}
    </h1>
    <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">Last updated {updated}</p>

    <nav class="flex flex-col gap-1.5 border-t border-border pt-4" aria-label="On this page">
      {#each sections as { id, title: sectionTitle } (id)}
        <a
          class={[
            'w-fit text-sm transition-colors',
            current === id ? 'font-bold text-foreground' : 'text-muted-foreground'
          ]}
          aria-current={current === id ? 'true' : undefined}
          href="#{id}"
        >
          {sectionTitle}
        </a>
      {/each}
    </nav>
  </div>

  <div class="body flex flex-col gap-8">
    {@render children()}
  </div>
</article>

<style>
  /* Every heading and paragraph in the body, set once here rather than repeated
     as classes on each of forty elements. */
  .body :global(section) {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    scroll-margin-top: 6rem;
  }

  .body :global(h2) {
    font-size: 1.375rem;
    font-weight: 700;
    line-height: 1.05;
    letter-spacing: -0.02em;
  }

  .body :global(p),
  .body :global(li) {
    font-size: 1rem;
    line-height: 1.6;
  }

  .body :global(.lede) {
    font-size: 1.125rem;
    line-height: 1.55;
  }

  .body :global(ul) {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin-inline-start: 1.25rem;
    list-style: disc;
  }

  .body :global(a) {
    font-weight: 500;
    color: var(--primary-ink);
  }
</style>
