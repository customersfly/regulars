<script lang="ts">
  import { countOf, formatCount } from '#lib/format.js';
  import { signupPath } from '#lib/guest-links.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import RestaurantMark from '#lib/components/restaurant-mark.svelte';
  import { bandStatus, statusBadge } from '#lib/components/restaurant-band.svelte';
  import Sparkline from '#lib/components/sparkline.svelte';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { RestaurantCardData } from '#lib/server/restaurants.js';

  /** The week's signups below which the line is left out: a flat floor and a spike says nothing. */
  const SPARKLINE_FLOOR = 5;

  /**
   * One restaurant: what it is, how it is doing and, in the console, what it still needs and
   * its doors. `chooser` is the dashboard's picker: the whole card opens the owner's Results,
   * and the slug (the console's handle for a restaurant) shows only with `showSlug`.
   */
  let {
    restaurant: r,
    chooser = false,
    showSlug = true,
  }: {
    restaurant: RestaurantCardData & { failedSends?: number };
    chooser?: boolean;
    showSlug?: boolean;
  } = $props();

  // Summed from the series the line is drawn from, so the two cannot disagree.
  let weekTotal = $derived(r.signupDays.reduce((sum, n) => sum + n, 0));
  let gaps = $derived(r.setup?.filter((check) => check.missing) ?? []);
  let href = $derived(chooser ? `/dashboard/${r.slug}` : `/admin/restaurants/${r.id}`);
</script>

<!-- The same geometry on every card, so twelve cards line up. -->
<Card.Root
  class={[
    'gap-4 p-5',
    chooser && 'relative focus-ring-within transition-colors has-[a:hover]:bg-muted/60',
  ]}
>
  <div class="flex items-start gap-3.5">
    <RestaurantMark name={r.name} logoKey={r.logoKey} size="md" />
    <div class="min-w-0 flex-1">
      <!-- The link truncates, not the heading, so the focus ring outside it is not clipped. -->
      <Card.Title class="flex">
        <!-- In the chooser one link is stretched over the card, so its name is the restaurant's alone. -->
        <a
          {href}
          class={[
            'min-w-0 truncate underline-offset-4 hover:underline',
            chooser && 'outline-none after:absolute after:inset-0',
          ]}
        >
          {r.name}
        </a>
      </Card.Title>
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {#if showSlug}
          <p class="min-w-0 truncate font-mono text-caption text-muted-foreground">/{r.slug}</p>
        {/if}
        {@render statusBadge(bandStatus({ paused: r.paused, demo: r.isDemo }), 'card', 'sm')}
        {#if r.failedSends && !chooser}
          <Badge size="sm" variant="alert" href="/admin/restaurants/{r.id}/sends">
            {countOf(r.failedSends, 'failed send')}
          </Badge>
        {/if}
      </div>
    </div>
    {#if chooser}
      <ArrowRightIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    {/if}
  </div>

  <!-- Three fixed cells, figure over label, so every card's numbers sit at the same x. -->
  <dl class="grid grid-cols-3 divide-x divide-background">
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">VIPs</dt>
      <dd class="font-display text-2xl leading-none tabular-nums">{formatCount(r.vips)}</dd>
    </div>
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">Signups, last 7 days</dt>
      <dd class="flex items-end gap-2">
        <span class="font-display text-2xl leading-none tabular-nums">
          {formatCount(weekTotal)}
        </span>
        {#if weekTotal >= SPARKLINE_FLOOR}
          <span class="block h-6 w-full max-w-14 min-w-0 [&>svg]:h-full">
            <Sparkline values={r.signupDays} form="line" />
          </span>
        {/if}
      </dd>
    </div>
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">Clicked</dt>
      <dd class="font-display text-2xl leading-none tabular-nums">{formatCount(r.clicks)}</dd>
    </div>
  </dl>

  {#if !chooser}
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <p class="text-caption text-muted-foreground">Setup</p>
      {#if r.setup === null}
        <span class="text-caption text-muted-foreground">Not applicable</span>
      {:else if gaps.length === 0}
        <Badge size="sm"><CheckIcon />Nothing outstanding</Badge>
      {:else}
        <ul class="flex flex-wrap gap-1.5" aria-label="Still to set up">
          {#each gaps as gap (gap.key)}
            <li>
              <Badge size="sm" variant="off"><CircleAlertIcon />{gap.label}</Badge>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <!-- A row of buttons, not a landmark: twelve cards would be twelve navs. -->
    <div class="mt-auto flex flex-wrap items-center gap-2 border-t border-background pt-3">
      <Button href="/admin/restaurants/{r.id}" variant="cta-charcoal" size="cta-sm">
        Manage<span class="sr-only">: {r.name}</span>
      </Button>
      <Button
        href="/dashboard/{r.slug}"
        target="_blank"
        rel="noopener"
        variant="cta-outline"
        size="cta-sm"
      >
        Owner view<span class="sr-only">: {r.name} (opens in a new tab)</span>
        <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
      </Button>
      <Button
        href={signupPath(r.slug)}
        target="_blank"
        rel="noopener"
        variant="cta-outline"
        size="cta-sm"
      >
        Guest signup<span class="sr-only">: {r.name} (opens in a new tab)</span>
        <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
      </Button>
    </div>
  {/if}
</Card.Root>
