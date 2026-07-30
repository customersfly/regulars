<script lang="ts">
  import type { Component } from 'svelte';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import type { Delta } from '$lib/dashboard/series';

  /**
   * One headline number: what it is, where it stands, and which way it is going.
   *
   * The delta is the reason an owner comes back. It always names the period it
   * compares against, because "+38" on its own is a number without a claim.
   */
  let {
    icon,
    label,
    value,
    delta = null,
    /** Names the comparison window, e.g. "previous 30 days". */
    previousLabel,
    /** Renders the delta's magnitude — currency for money, plain counts otherwise. */
    deltaFormat = (n: number) => String(n),
    sub
  }: {
    /** A Lucide icon — all this needs from it is that it takes a class. */
    icon: Component<{ class?: string }>;
    label: string;
    value: string;
    delta?: Delta | null;
    previousLabel?: string;
    deltaFormat?: (n: number) => string;
    sub?: string;
  } = $props();

  const Icon = $derived(icon);

  const percent = new Intl.NumberFormat('en-US', {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero'
  });

  // A true minus sign rather than a hyphen: at this size a hyphen next to a
  // digit reads as a dash in the label.
  let signed = $derived(
    delta
      ? `${delta.value > 0 ? '+' : delta.value < 0 ? '−' : ''}${deltaFormat(Math.abs(delta.value))}`
      : ''
  );

  /**
   * A rise gets the accent badge, anything else the quiet one.
   *
   * A decline is stated plainly rather than dressed up: the point of the tile is
   * to be worth trusting on the days it has bad news, or it is worth nothing on
   * the days it has good news.
   */
  let rising = $derived(delta !== null && delta.value > 0);
</script>

<Card.Root class="h-full gap-2">
  <Card.Header>
    <div class="flex items-center gap-2 text-sm text-muted-foreground">
      <Icon class="size-4 text-primary-ink" />
      {label}
    </div>
  </Card.Header>
  <Card.Content class="flex flex-col gap-2">
    <p class="text-3xl font-semibold tracking-tight">{value}</p>
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      {#if delta}
        <Badge variant={rising ? 'default' : 'secondary'} class="rounded-full">
          {#if delta.value > 0}
            <TrendingUpIcon data-icon="inline-start" />
          {:else if delta.value < 0}
            <TrendingDownIcon data-icon="inline-start" />
          {/if}
          {signed}
        </Badge>
        {#if previousLabel}
          <span class="text-xs text-muted-foreground">
            {#if delta.ratio !== null}{percent.format(delta.ratio)}{/if} vs {previousLabel}
          </span>
        {/if}
      {/if}
    </div>
    {#if sub}
      <p class="text-xs text-muted-foreground">{sub}</p>
    {/if}
  </Card.Content>
</Card.Root>
