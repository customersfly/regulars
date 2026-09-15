<script lang="ts">
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import * as InputGroup from '$lib/components/ui/input-group';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { cn } from '$lib/utils';
  import type { PageData } from './$types';

  /**
   * The chooser: which of these restaurants am I opening? Deliberately no setup
   * checklist and no second destination per card; those are the console's.
   */
  let { data }: { data: PageData } = $props();

  const num = new Intl.NumberFormat('en-US');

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

<header class="relative overflow-hidden border-b border-border/70 bg-card/40">
  <div class={cn('relative mx-auto w-full max-w-5xl px-4 pt-7', !controls && 'pb-7')}>
    <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
      <span
        class="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink ring-1 ring-foreground/15 ring-offset-2 ring-offset-background sm:size-14"
        aria-hidden="true"
      >
        <StoreIcon class="size-6 sm:size-7" />
      </span>

      <div class="min-w-0 flex-1">
        <h1 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
          {data.admin ? 'Every restaurant' : 'Your restaurants'}
        </h1>
        <p class="mt-1 text-sm text-muted-foreground">
          {#if data.admin}
            Each card opens the dashboard that restaurant's owner sees. You can switch between them
            at any time from the top of the dashboard.
          {:else}
            Pick the one you want to look at. You can switch between them at any time from the top
            of your dashboard.
          {/if}
        </p>
      </div>

      {#if data.admin}
        <span
          class="flex basis-full items-center gap-2 self-start rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:basis-auto"
        >
          <ShieldIcon class="size-3.5 shrink-0" aria-hidden="true" />
          Admin view
        </span>
      {/if}
    </div>

    {#if controls}
      <div class="mt-6 flex flex-wrap items-center gap-2 pb-4">
        <InputGroup.Root class="h-9 w-full bg-background/70 sm:max-w-xs">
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
          size="sm"
          variant="outline"
          value={sort}
          onValueChange={(value) => {
            // bits-ui clears a single-select group when the active item is
            // clicked again; there is no unsorted state to show.
            if (value) sort = value as 'name' | 'busiest';
          }}
          class="rounded-full bg-background/70 p-1 shadow-sm *:rounded-full *:border-0 *:data-[state=on]:bg-primary *:data-[state=on]:text-primary-foreground"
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
  </div>
</header>

<div class="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
  <Card.Root class="mb-6">
    <Card.Content class="flex flex-wrap items-center gap-x-2">
      <h2 class="text-sm font-medium text-muted-foreground">
        Across {data.admin ? 'all' : 'your'}
        {data.restaurants.length} restaurants
      </h2>
      {#if total.paused}
        <span class="text-sm font-medium text-destructive">
          &middot; {num.format(total.paused)} paused
        </span>
      {/if}
    </Card.Content>
    <div
      class="grid grid-cols-1 divide-y divide-border border-t sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      <div class="px-4 py-3">
        <p class="font-display text-2xl font-semibold tabular-nums">{num.format(total.vips)}</p>
        <p class="text-xs text-muted-foreground">VIPs, all time</p>
      </div>
      <div class="px-4 py-3">
        <p class="font-display text-2xl font-semibold tabular-nums">{num.format(total.clicks)}</p>
        <!-- Every offer, not only the welcome, so this reads higher than the Results tile. -->
        <p class="text-xs text-muted-foreground">link clicks, all offers</p>
      </div>
      <div class="px-4 py-3">
        <p class="font-display text-2xl font-semibold tabular-nums">{num.format(weekTotal)}</p>
        <p class="text-xs text-muted-foreground">signups in the last 7 days</p>
        <div class="mt-1.5 -mb-0.5 max-w-32">
          <Sparkline values={weekSeries} form="bar" />
        </div>
      </div>
    </div>
  </Card.Root>

  {#if shown.length}
    <ul class="grid gap-4 sm:grid-cols-2">
      {#each shown as rest (rest.id)}
        {@const thisWeek = week(rest)}
        <li>
          <a
            href="/dashboard/{rest.slug}"
            class="group block h-full rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Card.Root
              class={cn(
                'h-full gap-3 transition duration-200 group-hover:ring-primary/40',
                rest.paused && 'ring-destructive/30'
              )}
            >
              <Card.Content class="flex items-start gap-3">
                <BrandMark
                  name={rest.name}
                  logoKey={rest.logoKey}
                  size="sm"
                  class="ring-offset-2 ring-offset-card"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 class="truncate font-display text-lg leading-tight font-semibold">
                      {rest.name}
                    </h3>
                    {#if rest.isDemo}
                      <Badge variant="secondary" class="rounded-full">Demo</Badge>
                    {/if}
                    {#if rest.paused}
                      <Badge variant="destructive" class="gap-1 rounded-full">
                        <CirclePauseIcon class="size-3" />
                        Paused
                      </Badge>
                    {/if}
                  </div>
                  <p class="truncate font-mono text-xs text-muted-foreground">/{rest.slug}</p>
                </div>
                <ArrowRightIcon
                  class="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100"
                  aria-hidden="true"
                />
              </Card.Content>

              <Card.Content class="min-h-13">
                {#if rest.isDemo}
                  <!-- The demo's dashboard is generated, never counted from rows,
                       so "No signups yet" would be a falsehood here. -->
                  <div
                    class="flex h-full flex-col justify-center rounded-lg border border-dashed px-3 py-2"
                  >
                    <p class="text-sm font-medium">Sample data</p>
                    <p class="text-xs text-muted-foreground">
                      The demo's figures are generated, not counted from guests.
                    </p>
                  </div>
                {:else if rest.vips === 0}
                  <div
                    class="flex h-full flex-col justify-center rounded-lg border border-dashed px-3 py-2"
                  >
                    <p class="text-sm font-medium">No signups yet</p>
                    <p class="text-xs text-muted-foreground">
                      Guests join from <span class="font-mono">/{rest.slug}/vip</span>
                    </p>
                  </div>
                {:else}
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div class="w-20 shrink-0 sm:w-24">
                      <Sparkline values={rest.signupDays} form="bar" />
                    </div>
                    <!-- The sparkline is `aria-hidden`, so this line is where the week is stated. -->
                    <p class="min-w-36 flex-1 text-xs text-muted-foreground">
                      {num.format(thisWeek)}
                      {thisWeek === 1 ? 'signup' : 'signups'} in the last 7 days
                    </p>
                    {#if rest.lastSignup}
                      <p class="shrink-0 text-xs text-muted-foreground">
                        last signup {rest.lastSignup}
                      </p>
                    {/if}
                  </div>
                {/if}
              </Card.Content>

              <Card.Footer class="grid grid-cols-2 divide-x p-0">
                <div class="px-4 py-3">
                  <!-- An em dash, not a zero, for the demo: nothing counts its guests. -->
                  <p class="font-display text-xl font-semibold tabular-nums">
                    {rest.isDemo ? '—' : num.format(rest.vips)}
                  </p>
                  <p class="text-xs text-muted-foreground">
                    {rest.vips === 1 && !rest.isDemo ? 'VIP' : 'VIPs'}
                  </p>
                </div>
                <div class="px-4 py-3">
                  <p class="font-display text-xl font-semibold tabular-nums">
                    {rest.isDemo ? '—' : num.format(rest.clicks)}
                  </p>
                  <p class="text-xs text-muted-foreground">
                    {rest.clicks === 1 && !rest.isDemo ? 'link click' : 'link clicks'}, all offers
                  </p>
                </div>
              </Card.Footer>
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
