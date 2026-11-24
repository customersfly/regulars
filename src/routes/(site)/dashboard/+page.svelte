<script lang="ts">
  import { countOf, formatCount } from '#lib/format.js';
  import { signupPath } from '#lib/guest-links.js';
  import BrandMark from '#lib/components/guest/brand-mark.svelte';
  import { bandStatus, statusBadge } from '#lib/components/restaurant-band.svelte';
  import Segmented from '#lib/components/dashboard/segmented.svelte';
  import Sparkline from '#lib/components/dashboard/sparkline.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as InputGroup from '#lib/components/ui/input-group/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import type { PageData } from './$types';

  // Which restaurant am I opening? One destination per card; setup lives in the console.
  let { data }: { data: PageData } = $props();

  /** The week's signups for one restaurant, summed from the series drawn. */
  const week = (r: { signupDays: readonly number[] }) =>
    r.signupDays.reduce((sum, n) => sum + n, 0);

  let total = $derived({
    vips: data.restaurants.reduce((sum, r) => sum + r.vips, 0),
    clicks: data.restaurants.reduce((sum, r) => sum + r.clicks, 0),
    paused: data.restaurants.filter((r) => r.paused).length
  });

  // Added day by day, so the strip's line is the same series its caption totals.
  let weekSeries = $derived(
    data.restaurants.reduce<number[]>(
      (acc, r) => acc.map((n, i) => n + (r.signupDays[i] ?? 0)),
      Array<number>(data.restaurants[0]?.signupDays.length ?? 0).fill(0)
    )
  );
  let weekTotal = $derived(weekSeries.reduce((sum, n) => sum + n, 0));

  const SORTS = [
    { key: 'name', label: 'A–Z' },
    { key: 'busiest', label: 'Busiest week' }
  ] as const;

  // Filtering and sorting appear together, past the same threshold as the console's filter.
  let query = $state('');
  let sort = $state<(typeof SORTS)[number]['key']>('name');
  let controls = $derived(data.restaurants.length > 6);
  let needle = $derived(query.trim().toLowerCase());

  let shown = $derived.by(() => {
    const list = needle
      ? data.restaurants.filter(
          (r) => r.name.toLowerCase().includes(needle) || r.slug.includes(needle)
        )
      : data.restaurants;
    // The query already ordered by name, so that arm is the list untouched.
    if (sort === 'name') return list;
    return [...list].sort((a, b) => week(b) - week(a) || a.name.localeCompare(b.name));
  });

  let title = $derived(data.admin ? 'Restaurants' : 'Your restaurants');
</script>

<Seo {title} noindex />

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 class="font-display text-4xl sm:text-5xl lg:text-[3.5rem]">
        {data.admin ? 'Every restaurant' : 'Your restaurants'}
      </h1>
      {#if data.admin}
        <!-- Every card below opens someone else's dashboard. -->
        <Badge variant="ink"><ShieldIcon />Admin view</Badge>
      {/if}
    </div>
    <p class="max-w-[62ch] text-small leading-relaxed text-muted-foreground">
      {#if data.admin}
        Each card opens the dashboard that restaurant’s owner sees. You can switch between them at
        any time from the top of the dashboard.
      {:else}
        Pick the one you want to look at. You can switch between them at any time from the top of
        your dashboard.
      {/if}
    </p>
  </div>

  {#if controls}
    <div class="flex flex-wrap items-center gap-2">
      <!-- The admin guest search's field: a card block with the 3:1 field edge. -->
      <InputGroup.Root
        class="min-h-11 w-full rounded-xl border-2 border-input bg-card sm:w-80 dark:bg-card"
      >
        <InputGroup.Addon>
          <SearchIcon />
        </InputGroup.Addon>
        <InputGroup.Input
          bind:value={query}
          type="search"
          placeholder={data.admin ? 'Filter by name or slug…' : 'Filter by name…'}
          aria-label="Filter restaurants"
        />
      </InputGroup.Root>

      <Segmented options={SORTS} bind:value={sort} label="Sort restaurants" />

      <p class="sr-only" role="status">
        {shown.length} of {data.restaurants.length} restaurants shown
      </p>
    </div>
  {/if}

  <!--
    The totals, one row across a single card. The 7-day cell is the lit one:
    it is the number an owner opens this page to see, and the only cell whose
    figure is still moving.
  -->
  <Card.Root class="gap-0 overflow-hidden py-0">
    <div class="grid sm:grid-cols-[1.2fr_1fr_1fr_1fr]">
      <div class="flex items-center px-6 py-5">
        <h2 class="text-lg font-bold">
          Across {data.admin ? 'all' : 'your'}
          {data.restaurants.length} restaurants
          {#if total.paused}
            <span class="font-medium text-destructive">
              &middot; {formatCount(total.paused)} paused
            </span>
          {/if}
        </h2>
      </div>

      <div class="border-t border-muted px-6 py-5 sm:border-t-0 sm:border-l">
        <p class="font-display text-4xl">{formatCount(total.vips)}</p>
        <p class="mt-1.5 text-caption text-muted-foreground">VIPs, all time</p>
      </div>

      <div class="border-t border-muted px-6 py-5 sm:border-t-0 sm:border-l">
        <p class="font-display text-4xl">{formatCount(total.clicks)}</p>
        <!-- Every offer, not only the welcome, so this reads higher than the Results tile. -->
        <p class="mt-1.5 text-caption text-muted-foreground">link clicks, all offers</p>
      </div>

      <div class="flex flex-col gap-1.5 bg-primary px-6 py-5 text-primary-foreground">
        <p class="font-display text-4xl">{formatCount(weekTotal)}</p>
        <div class="flex items-end justify-between gap-3">
          <!-- The sparkline is `aria-hidden`, so this line is where the week is stated. -->
          <p class="text-caption">signups in the last 7 days</p>
          <div class="w-20 shrink-0">
            <Sparkline values={weekSeries} form="bar" color="var(--primary-foreground)" />
          </div>
        </div>
      </div>
    </div>
  </Card.Root>

  {#if shown.length}
    <ul class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {#each shown as rest (rest.id)}
        {@const thisWeek = week(rest)}
        <li>
          <!-- One link, stretched over the card, so its name is the restaurant's alone. -->
          <Card.Root
            class={[
              'relative h-full gap-4 focus-ring-within transition-colors has-[a:hover]:bg-accent',
              rest.paused && 'ring-1 ring-destructive/30'
            ]}
          >
            <Card.Content class="flex items-center gap-3">
              <BrandMark name={rest.name} logoKey={rest.logoKey} size="sm" />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Card.Title level={3} class="min-w-0 truncate">
                    <a
                      href="/dashboard/{rest.slug}"
                      class="outline-none after:absolute after:inset-0"
                    >
                      {rest.name}
                    </a>
                  </Card.Title>
                  <!-- The band's own chip, so a restaurant's state reads the same everywhere. -->
                  {@render statusBadge(
                    bandStatus({ paused: rest.paused, demo: rest.isDemo }),
                    'card',
                    'sm'
                  )}
                </div>
                <!-- The slug is the console's handle for a restaurant; an owner knows it by name. -->
                {#if data.admin}
                  <p class="truncate font-mono text-caption text-muted-foreground">
                    /{rest.slug}
                  </p>
                {/if}
              </div>
              <ArrowRightIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Card.Content>

            <Card.Content>
              {#if rest.isDemo}
                <!-- The demo's dashboard is generated, never counted from rows,
                     so "No signups yet" would be a falsehood here. -->
                <div class="rounded-xl border-2 border-dashed border-border px-3.5 py-3">
                  <p class="font-medium">Sample data</p>
                  <p class="text-caption text-muted-foreground">
                    The demo’s figures are generated, not counted from guests.
                  </p>
                </div>
              {:else if rest.vips === 0}
                <div class="rounded-xl border-2 border-dashed border-border px-3.5 py-3">
                  <p class="font-medium">No signups yet</p>
                  <p class="text-caption break-words text-muted-foreground">
                    {#if data.admin}
                      Guests join from <span class="font-mono break-all">
                        {signupPath(rest.slug)}
                      </span>
                    {:else}
                      Guests join from your signup code.
                    {/if}
                  </p>
                </div>
              {:else}
                <div class="flex items-end justify-between gap-3">
                  <div class="min-w-0">
                    <!-- The sparkline is `aria-hidden`, so the week is stated here. -->
                    <p class="font-medium tabular-nums">
                      {countOf(thisWeek, 'signup')} in the last 7&nbsp;days
                    </p>
                    {#if rest.lastSignup}
                      <p class="text-caption text-muted-foreground">
                        last signup {rest.lastSignup}
                      </p>
                    {/if}
                  </div>
                  <div class="w-24 shrink-0">
                    <Sparkline values={rest.signupDays} form="bar" color="var(--chart-2)" />
                  </div>
                </div>
              {/if}
            </Card.Content>

            <Card.Content class="grid grid-cols-2 gap-3 border-t border-muted pt-4">
              <!-- A word, not a zero, for the demo: nothing counts its guests. -->
              <div>
                {#if rest.isDemo}
                  <p class="pt-1 text-base font-bold text-muted-foreground">Sample</p>
                {:else}
                  <p class="font-display text-2xl">{formatCount(rest.vips)}</p>
                {/if}
                <p class="text-caption text-muted-foreground">
                  {rest.vips === 1 && !rest.isDemo ? 'VIP' : 'VIPs'}
                </p>
              </div>
              <div>
                {#if rest.isDemo}
                  <p class="pt-1 text-base font-bold text-muted-foreground">Sample</p>
                {:else}
                  <p class="font-display text-2xl">{formatCount(rest.clicks)}</p>
                {/if}
                <p class="text-caption text-muted-foreground">
                  {rest.clicks === 1 && !rest.isDemo ? 'link click' : 'link clicks'}, all offers
                </p>
              </div>
            </Card.Content>
          </Card.Root>
        </li>
      {/each}
    </ul>
  {:else}
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon">
          <SearchXIcon />
        </Empty.Media>
        <Empty.Title>No restaurant matches</Empty.Title>
        <Empty.Description>Nothing is named anything like “{query.trim()}”.</Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {/if}
</div>
