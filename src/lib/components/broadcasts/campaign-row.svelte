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
    /** Draws the medallion in the accent, for a row that is doing something now. */
    accent = false,
    badge,
    right
  }: {
    href: string;
    icon: typeof ChevronRightIcon;
    title: string;
    /** The second line, truncated. Omitted entirely when empty. */
    description?: string;
    accent?: boolean;
    /** Rendered beside the title — a status badge, progress counts. */
    badge?: Snippet;
    /** The right-hand column, before the chevron. */
    right?: Snippet;
  } = $props();
</script>

<!-- The link is stretched over the row (`after:absolute after:inset-0`)
     rather than wrapping it: a whole-row <a> reads every badge, count and
     date into one paragraph-long accessible name, where this keeps the link's
     name the title alone. The ring classes mirror ui/card's, re-anchored on
     the wrapper since the focusable element is inside it. -->
<div
  class="group relative flex items-center gap-3.5 rounded-xl bg-card p-3.5 ring-1 ring-foreground/10 transition-colors hover:bg-muted/40 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring"
>
  <span
    class="flex size-10 shrink-0 items-center justify-center rounded-xl {accent
      ? 'bg-primary/20 text-primary-ink'
      : 'bg-muted text-muted-foreground'}"
    aria-hidden="true"
  >
    <Icon class="size-[1.15rem]" />
  </span>

  <div class="min-w-0 flex-1">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a
        {href}
        class="min-w-0 truncate text-sm font-medium outline-none after:absolute after:inset-0"
      >
        {title}
      </a>
      {@render badge?.()}
    </div>
    {#if description}
      <p class="mt-0.5 truncate text-sm text-muted-foreground">{description}</p>
    {/if}
  </div>
  {@render right?.()}
  <ChevronRightIcon
    class="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
  />
</div>
