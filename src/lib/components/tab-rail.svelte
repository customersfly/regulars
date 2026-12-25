<script lang="ts" module>
  import type { NavLink } from '#lib/navigation.js';

  export interface RailTab extends NavLink {
    /**
     * A page this copy of the rail does not carry (the demo's Campaigns and Settings):
     * drawn as plain text with a lock, never a link. `href` then only keys it.
     */
    locked?: boolean;
  }
</script>

<script lang="ts">
  import { rail } from '#lib/attachments/rail.js';
  import { formatCount } from '#lib/format.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import LockIcon from '@lucide/svelte/icons/lock';
  import { cn } from '#lib/utils.js';

  /**
   * A segmented pill of links, the current one charcoal: the console's sections, a
   * restaurant's pages, the owner band. The scroller carries the fade, since a mask fades
   * everything its element paints; `class` places it.
   */
  let {
    label,
    tabs,
    currentAs = 'page',
    class: className,
  }: {
    label: string;
    tabs: readonly RailTab[];
    /** `true` for in-page anchors, which are not pages. */
    currentAs?: 'page' | 'true';
    class?: string;
  } = $props();
</script>

<!-- With a locked tab the rail itself takes focus, so a keyboard can still scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<nav
  {@attach rail}
  aria-label={label}
  tabindex={tabs.some((tab) => tab.locked) ? 0 : undefined}
  class={cn('-mx-4 rail-fade overflow-x-auto px-4', className)}
>
  <div class="inline-flex gap-1 rounded-3xl bg-card p-1 shadow-hard">
    {#each tabs as tab (tab.href)}
      {#if tab.locked}
        <span
          class="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-small font-medium whitespace-nowrap text-muted-foreground"
        >
          {tab.label}
          <LockIcon class="size-3.5" aria-hidden="true" />
          <span class="sr-only">(not in the demo)</span>
        </span>
      {:else}
        <a
          href={tab.href}
          target={tab.external ? '_blank' : undefined}
          rel={tab.external ? 'noopener' : undefined}
          aria-current={tab.current ? currentAs : undefined}
          class={cn(
            'flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-small whitespace-nowrap transition-colors',
            tab.current ? 'bg-foreground font-bold text-background' : 'font-medium hover:bg-muted',
          )}
        >
          <span>
            {tab.label}{#if tab.count}
              <span class="tabular-nums">&nbsp;· {formatCount(tab.count)}</span>
            {/if}
          </span>
          {#if tab.external}
            <ArrowUpRightIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span class="sr-only">(opens in a new tab)</span>
          {/if}
        </a>
      {/if}
    {/each}
  </div>
</nav>
