<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import type { Snippet } from 'svelte';

  /**
   * One row in a campaigns card — the always-on list and the one-time list
   * render the same shell, and they sit stacked on the same page, so a
   * divergence between them is visible side by side. This is the one copy.
   */
  let {
    href,
    icon: Icon,
    title,
    description,
    badge,
    right
  }: {
    href: string;
    icon: typeof ChevronRightIcon;
    title: string;
    /** The second line, truncated. Omitted entirely when empty. */
    description?: string;
    /** Rendered beside the title — a status badge, progress counts. */
    badge?: Snippet;
    /** The right-hand column, before the chevron. */
    right?: Snippet;
  } = $props();
</script>

<!-- The link is stretched over the row (`after:absolute after:inset-0`)
     rather than wrapping it: a whole-row <a> reads every badge, count and
     date into one paragraph-long accessible name, where this keeps the link's
     name the title alone. The ring classes mirror ui/item's focus treatment,
     re-anchored on the wrapper since the focusable element is inside it. -->
<div
  class="relative flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50 has-[a:focus-visible]:border-ring has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50"
>
  <Icon class="size-5 shrink-0 text-muted-foreground" />
  <div class="min-w-0 flex-1">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a {href} class="min-w-0 truncate text-sm font-medium outline-none after:absolute after:inset-0">
        {title}
      </a>
      {@render badge?.()}
    </div>
    {#if description}
      <p class="mt-0.5 truncate text-sm text-muted-foreground">{description}</p>
    {/if}
  </div>
  {@render right?.()}
  <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
</div>
