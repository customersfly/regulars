<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import type { Snippet } from 'svelte';

  /**
   * One row in a campaigns list — the shell every one-time campaign is drawn
   * in, so a divergence between two of them would be visible in the same
   * scroll. This is the one copy.
   */
  let {
    href,
    icon: Icon,
    title,
    description,
    /** Fills the medallion, for a row that has run or is running now. */
    filled = false,
    badge,
    right
  }: {
    href: string;
    icon: typeof ChevronRightIcon;
    title: string;
    /** The second line, truncated. Omitted entirely when empty. */
    description?: string;
    filled?: boolean;
    /** Rendered beside the title — a status chip, progress counts. */
    badge?: Snippet;
    /** The right-hand column, before the chevron. */
    right?: Snippet;
  } = $props();
</script>

<!-- The link is stretched over the row (`after:absolute after:inset-0`)
     rather than wrapping it: a whole-row <a> reads every badge, count and
     date into one paragraph-long accessible name, where this keeps the link's
     name the title alone. A hairline separates rows inside the card. -->
<div
  class="group relative flex items-center gap-3.5 border-t border-muted py-3.5 first:border-t-0 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50"
>
  <span
    class="flex size-11 shrink-0 items-center justify-center rounded-xl {filled
      ? 'bg-foreground text-background'
      : 'bg-background text-foreground'}"
    aria-hidden="true"
  >
    <Icon class="size-5" />
  </span>

  <div class="min-w-0 flex-1">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a
        {href}
        class="min-w-0 truncate text-[15px] font-bold outline-none after:absolute after:inset-0"
      >
        {title}
      </a>
      {@render badge?.()}
    </div>
    {#if description}
      <p class="mt-0.5 truncate text-[13px] text-muted-foreground">{description}</p>
    {/if}
  </div>
  {@render right?.()}
  <ChevronRightIcon
    class="size-4.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
  />
</div>
