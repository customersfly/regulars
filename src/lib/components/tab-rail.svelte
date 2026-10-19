<script lang="ts" module>
  export interface RailTab {
    href: string;
    label: string;
    current: boolean;
    /** Said beside the label; zero and null say nothing. */
    count?: number | null;
    /** Leaves the console: opens in a new tab, marked with an arrow. */
    external?: boolean;
    /**
     * A page this copy of the rail does not carry (the demo's Campaigns and
     * Settings): drawn with a lock as plain text, never a link. `href` then only keys it.
     */
    locked?: boolean;
  }
</script>

<script lang="ts">
  import { rail } from '#lib/actions/rail.js';
  import { formatCount } from '#lib/format.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import LockIcon from '@lucide/svelte/icons/lock';
  import { cn } from '#lib/utils.js';

  /**
   * A segmented pill of links, the current one charcoal: the console's sections,
   * a restaurant's pages, the owner band, the handbook's sections on a phone.
   * The scroller carries the fade, since a mask fades everything its element
   * paints; `class` places it.
   */
  let {
    label,
    tabs,
    currentAs = 'page',
    class: className
  }: {
    label: string;
    tabs: readonly RailTab[];
    /** `true` for in-page anchors, which are not pages. */
    currentAs?: 'page' | 'true';
    class?: string;
  } = $props();
</script>

<!-- A locked tab cannot take focus, so with one the rail itself does: a keyboard can
     then scroll it (arrow keys) to show every tab (WCAG's focusable scroll region). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<nav
  use:rail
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
            tab.current ? 'bg-foreground font-bold text-background' : 'font-medium hover:bg-muted'
          )}
        >
          <span>
            {tab.label}{#if tab.count}<span class="tabular-nums"
                >&nbsp;· {formatCount(tab.count)}</span
              >{/if}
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
