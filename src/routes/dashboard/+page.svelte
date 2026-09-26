<script lang="ts">
  import { formatCount } from '$lib/format';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import Seo from '$lib/components/seo.svelte';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import * as InputGroup from '$lib/components/ui/input-group';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import { cn } from '$lib/utils';
  import type { PageData } from './$types';

  /**
   * The chooser: which of these restaurants am I opening? Deliberately no setup
   * checklist and no second destination per card; those are the console's.
   */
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

  // Filtering and sorting appear together, past the same threshold as the console's filter.
  let query = $state('');
  let sort = $state<'name' | 'busiest'>('name');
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
        <!-- Stated, because this list is longer than any one owner's and every
             card below opens someone else's dashboard. -->
        <span
          class="flex items-center gap-2 rounded-full bg-foreground px-3 py-1.5 text-[0.8125rem] font-bold text-background"
        >
          <ShieldIcon class="size-3.5 shrink-0" aria-hidden="true" />
          Admin view
        </span>
      {/if}
    </div>
    <p class="max-w-[62ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
      {#if data.admin}
        Each card opens the dashboard that restaurant's owner sees. You can switch between them at
        any time from the top of the dashboard.
      {:else}
        Pick the one you want to look at. You can switch between them at any time from the top of
        your dashboard.
      {/if}
    </p>
  </div>

  {#if controls}
    <div class="flex flex-wrap items-center gap-2">
      <InputGroup.Root class="min-h-12 w-full rounded-xl border-2 border-card bg-card sm:max-w-xs">
        <InputGroup.Addon>
          <SearchIcon />
        </InputGroup.Addon>
        <InputGroup.Input
          bind:value={query}
          type="search"
          placeholder="Filter by name or slug…"
          aria-label="Filter restaurants"
        />
      </InputGroup.Root>

      <ToggleGroup.Root
        type="single"
        variant="outline"
        value={sort}
        onValueChange={(value) => {
          // bits-ui clears a single-select group when the active item is
          // clicked again; there is no unsorted state to show.
          if (value) sort = value as 'name' | 'busiest';
        }}
        class="gap-1 rounded-xl bg-card p-1 shadow-hard *:h-10 *:rounded-[0.75rem] *:border-0 *:bg-transparent *:px-4 *:font-bold *:data-[state=on]:bg-foreground *:data-[state=on]:text-background"
        aria-label="Sort restaurants"
      >
        <ToggleGroup.Item value="name">A–Z</ToggleGroup.Item>
        <ToggleGroup.Item value="busiest">Busiest week</ToggleGroup.Item>
      </ToggleGroup.Root>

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
  <Card.Root class="gap-0 overflow-hidden py-0 ring-0 shadow-hard">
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
        <p class="mt-1.5 text-[0.8125rem] text-muted-foreground">VIPs, all time</p>
      </div>

      <div class="border-t border-muted px-6 py-5 sm:border-t-0 sm:border-l">
        <p class="font-display text-4xl">{formatCount(total.clicks)}</p>
        <!-- Every offer, not only the welcome, so this reads higher than the Results tile. -->
        <p class="mt-1.5 text-[0.8125rem] text-muted-foreground">link clicks, all offers</p>
      </div>

      <div class="flex flex-col gap-1.5 bg-primary px-6 py-5 text-primary-foreground">
        <p class="font-display text-4xl">{formatCount(weekTotal)}</p>
        <div class="flex items-end justify-between gap-3">
          <!-- The sparkline is `aria-hidden`, so this line is where the week is stated. -->
          <p class="text-[0.8125rem]">signups in the last 7 days</p>
          <div class="w-20 shrink-0">
            <Sparkline values={weekSeries} form="bar" color="var(--primary-foreground)" />
          </div>
        </div>
      </div>
    </div>
  </Card.Root>

  {#if shown.length}
    <ul class="grid gap-4 lg:grid-cols-2">
      {#each shown as rest (rest.id)}
        {@const thisWeek = week(rest)}
        <li>
          <a
            href="/dashboard/{rest.slug}"
            class="group block h-full rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Card.Root
              class={cn(
                'h-full gap-4 ring-0 shadow-hard transition-colors group-hover:bg-accent',
                rest.paused && 'ring-1 ring-destructive/30'
              )}
            >
              <Card.Content class="flex items-center gap-3">
                <BrandMark name={rest.name} logoKey={rest.logoKey} size="sm" />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 class="truncate text-xl font-bold">{rest.name}</h3>
                    {#if rest.isDemo}
                      <span
                        class="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground"
                      >
                        Demo
                      </span>
                    {/if}
                    {#if rest.paused}
                      <span
                        class="flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-bold text-destructive"
                      >
                        <CirclePauseIcon class="size-3" />
                        Paused
                      </span>
                    {/if}
                  </div>
                  <p class="truncate font-mono text-[0.8125rem] text-muted-foreground">
                    /{rest.slug}
                  </p>
                </div>
                <ArrowRightIcon
                  class="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Card.Content>

              <Card.Content>
                {#if rest.isDemo}
                  <!-- The demo's dashboard is generated, never counted from rows,
                       so "No signups yet" would be a falsehood here. -->
                  <div class="rounded-[0.875rem] border-2 border-dashed border-border px-3.5 py-3">
                    <p class="font-medium">Sample data</p>
                    <p class="text-[0.8125rem] text-muted-foreground">
                      The demo's figures are generated, not counted from guests.
                    </p>
                  </div>
                {:else if rest.vips === 0}
                  <div class="rounded-[0.875rem] border-2 border-dashed border-border px-3.5 py-3">
                    <p class="font-medium">No signups yet</p>
                    <p class="text-[0.8125rem] text-muted-foreground">
                      Guests join from <span class="font-mono">/{rest.slug}/vip</span>
                    </p>
                  </div>
                {:else}
                  <div class="flex items-end justify-between gap-3">
                    <div class="min-w-0">
                      <!-- The sparkline is `aria-hidden`, so this line is where the week is stated. -->
                      <p class="font-medium">
                        {formatCount(thisWeek)}
                        {thisWeek === 1 ? 'signup' : 'signups'} in the last 7 days
                      </p>
                      {#if rest.lastSignup}
                        <p class="text-[0.8125rem] text-muted-foreground">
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
                <div>
                  <!-- A word, not a zero, for the demo: nothing counts its guests. -->
                  {#if rest.isDemo}
                    <p class="pt-1 text-base font-bold text-muted-foreground">Sample</p>
                  {:else}
                    <p class="font-display text-2xl">{formatCount(rest.vips)}</p>
                  {/if}
                  <p class="text-[0.8125rem] text-muted-foreground">
                    {rest.vips === 1 && !rest.isDemo ? 'VIP' : 'VIPs'}
                  </p>
                </div>
                <div>
                  {#if rest.isDemo}
                    <p class="pt-1 text-base font-bold text-muted-foreground">Sample</p>
                  {:else}
                    <p class="font-display text-2xl">{formatCount(rest.clicks)}</p>
                  {/if}
                  <p class="text-[0.8125rem] text-muted-foreground">
                    {rest.clicks === 1 && !rest.isDemo ? 'link click' : 'link clicks'}, all offers
                  </p>
                </div>
              </Card.Content>
            </Card.Root>
          </a>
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
