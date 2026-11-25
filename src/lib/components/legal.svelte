<script lang="ts">
  import type { Snippet } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { spyOn } from '#lib/actions/scroll-spy.js';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  /**
   * The shape both legal pages are set in: the title and the section list held
   * in a sticky column, the prose in a reading measure beside it. Below `lg`
   * the list folds into a closed "On this page" disclosure, so the lede comes first. `sections` is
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

  // The list is always open beside the prose; below `lg` it is the reader's to
  // open. A derived is writable, so the disclosure's own toggle still works and
  // crossing the breakpoint resets it.
  const wide = new MediaQuery('min-width: 64rem', false);
  let open = $derived(wide.current);

  // A thin band a fifth of the way down. Past the last section the list keeps
  // it marked, so a report of none is left out.
  $effect(() =>
    spyOn(
      sections.map(({ id }) => id),
      '-20% 0px -70% 0px',
      (id) => {
        if (id) seen = id;
      }
    )
  );
</script>

<article
  class="mx-auto grid w-full max-w-6xl gap-10 px-6 pt-8 pb-16 sm:pb-20 lg:grid-cols-[16.25rem_minmax(0,40rem)] lg:gap-16"
>
  <div class="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start">
    <h1 class="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[0.9] text-balance">
      {title}
    </h1>
    <p class="text-caption leading-relaxed text-muted-foreground">Last updated {updated}</p>

    <details class="group border-t border-border pt-4" bind:open>
      <summary
        class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold lg:hidden [&::-webkit-details-marker]:hidden"
      >
        On this page
        <ChevronDownIcon
          class="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <nav class="flex flex-col gap-1.5 max-lg:pt-1 max-lg:pb-2" aria-label="On this page">
        {#each sections as { id, title: sectionTitle } (id)}
          <!-- The scroll-spy marks the current section only where the list stays in view. -->
          {@const here = wide.current && current === id}
          <a
            class={[
              'w-fit py-0.5 text-sm transition-colors',
              here ? 'font-bold text-foreground' : 'text-muted-foreground hover:text-foreground'
            ]}
            aria-current={here ? 'true' : undefined}
            href="#{id}"
          >
            {sectionTitle}
          </a>
        {/each}
      </nav>
    </details>
  </div>

  <div class="body flex flex-col gap-8">
    {@render children()}
  </div>
</article>

<style>
  /* Open from `lg` before the script runs, so a wide first paint never hides the list. */
  @media (width >= 64rem) {
    details::details-content {
      content-visibility: visible;
      display: contents;
    }
  }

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
