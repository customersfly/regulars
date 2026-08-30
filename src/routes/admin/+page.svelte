<script lang="ts">
  import RestaurantCard from '$lib/components/admin/restaurant-card.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import * as InputGroup from '$lib/components/ui/input-group';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SearchIcon from '@lucide/svelte/icons/search';
  import StoreIcon from '@lucide/svelte/icons/store';
  import type { PageData } from './$types';

  // Display only, deliberately: this page has no actions. Everything done *to* a
  // restaurant — including inviting and removing its owners — belongs on the
  // restaurant's own page, which every card's name and Manage link open.
  let { data }: { data: PageData } = $props();

  let anyStale = $derived(data.jobs.some((job) => job.status === 'stale'));
  // `null` is a count that could not be taken, and is not the same as zero —
  // so it stays out of the total and the sentence says nothing rather than
  // reporting a loss of none.
  let agedOutTotal = $derived((data.agedOut.reminders ?? 0) + (data.agedOut.reviewRequests ?? 0));
  let agedOutSentence = $derived(
    [
      data.agedOut.reminders
        ? `${data.agedOut.reminders} reminder${data.agedOut.reminders === 1 ? '' : 's'}`
        : null,
      data.agedOut.reviewRequests
        ? `${data.agedOut.reviewRequests} review request${data.agedOut.reviewRequests === 1 ? '' : 's'}`
        : null
    ]
      .filter(Boolean)
      .join(' and ')
  );

  let needAttention = $derived(data.restaurants.filter((r) => r.setup.kind === 'gaps').length);

  /**
   * Filtering appears only once scanning stops working.
   *
   * Below a screenful the box is worse than nothing — one more control between
   * an admin and a list they can already read in full. The threshold is
   * roughly what fits above the fold, not a round number.
   */
  let query = $state('');
  let showFilter = $derived(data.restaurants.length > 6);
  let needle = $derived(query.trim().toLowerCase());
  let shown = $derived(
    showFilter && needle
      ? data.restaurants.filter(
          (r) => r.name.toLowerCase().includes(needle) || r.slug.includes(needle)
        )
      : data.restaurants
  );
</script>

<Seo title="Admin" description="CustomersFly administration." noindex />

<!-- The health strip leads, because it is the one thing on this page that is
     time-critical: the schedules watch each other, and this page is the last
     trigger in that ring — the only one that fires when all three have stopped
     together. Small while everything runs, red-edged when it does not. -->
<Card.Root class="mb-8 {anyStale ? 'ring-destructive/40' : ''}">
  <Card.Content>
    <h2 class="font-display text-lg font-semibold">Scheduled jobs</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      The <span class="font-mono">customersfly-cron</span> worker drives all three. Each records
      itself here on every successful run, so silence is the only sign one has stopped — nothing
      else would show it.
    </p>
  </Card.Content>

  <div
    class="grid grid-cols-1 divide-y divide-border border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0"
  >
    {#each data.jobs as job (job.job)}
      <div class="flex items-center gap-3 px-4 py-3">
        <!-- The dot is decoration; the word beside it carries the state. A
             colour-only status is one an admin reading in bright sun, or with
             any colour-vision difference, would read as "fine". -->
        {#if job.status === 'stale'}
          <span class="size-2 shrink-0 rounded-full bg-destructive" aria-hidden="true"></span>
        {:else if job.status === 'never'}
          <span
            class="size-2 shrink-0 rounded-full border border-muted-foreground/60"
            aria-hidden="true"
          ></span>
        {:else}
          <span class="relative flex size-2 shrink-0" aria-hidden="true">
            <span
              class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
            ></span>
            <span class="relative inline-flex size-2 rounded-full bg-primary-ink"></span>
          </span>
        {/if}
        <div class="min-w-0">
          <p class="truncate text-sm font-medium first-letter:uppercase">{job.label}</p>
          <p class="text-xs">
            {#if job.status === 'stale'}
              <span class="font-medium text-destructive">Overdue</span>
              <span class="text-muted-foreground">· last success {job.ageLabel}</span>
            {:else if job.status === 'never'}
              <!-- Deliberately not red: on a fresh database this is simply the
                   state before the first run, and nothing distinguishes it from
                   a job that was never deployed. -->
              <span class="text-muted-foreground">No run recorded yet</span>
            {:else}
              <span class="text-muted-foreground">Ran {job.ageLabel}</span>
            {/if}
          </p>
        </div>
      </div>
    {/each}
  </div>

  <!-- Zero-suppressed on purpose: this card's whole design is that silence
       means healthy, and a permanent "0 aged out" would be the one line on it
       that says nothing. Not red either — nothing has failed, and the jobs
       above are what red means here. -->
  {#if agedOutTotal > 0}
    <Card.Content>
      <p class="text-sm text-muted-foreground">
        <span class="font-medium text-foreground">{agedOutSentence}</span> reached the end of the
        sending window unsent in the last 24 hours. Offers are entering the window faster than the
        sequence drains it — these guests have no failed row to retry, because no send was ever
        attempted.
      </p>
    </Card.Content>
  {/if}
</Card.Root>

<div class="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div>
    <h2 class="font-display text-xl font-semibold">Restaurants</h2>
    <p class="mt-0.5 max-w-prose text-sm text-muted-foreground">
      {#if needAttention > 0}
        <!-- Counted, not a ratio: the demo can never be in the numerator, so
             any denominator drawn from the full list understates how many
             restaurants were even eligible. -->
        {needAttention}
        {needAttention === 1 ? 'restaurant' : 'restaurants'} still {needAttention === 1
          ? 'needs'
          : 'need'} something before {needAttention === 1 ? 'it is' : "they're"} fully set up.
      {:else}
        Every restaurant account, what it still needs, and whether guests are actually using it.
      {/if}
    </p>
  </div>
  <Button href="/admin/restaurants/new" size="sm">
    <PlusIcon />
    New restaurant
  </Button>
</div>

{#if showFilter}
  <div class="mb-4">
    <InputGroup.Root class="h-9 max-w-sm">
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
    <!-- Announced rather than only drawn: a filter that silently empties the
         list below it is the one state a screen reader would never hear. -->
    <p class="sr-only" role="status">
      {shown.length} of {data.restaurants.length} restaurants shown
    </p>
  </div>
{/if}

<div class="flex flex-col gap-4">
  {#each shown as restaurant (restaurant.id)}
    <RestaurantCard {restaurant} />
  {:else}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Media variant="icon">
          <StoreIcon />
        </Empty.Media>
        <Empty.Title>
          {data.restaurants.length ? 'Nothing matches that' : 'No restaurants yet'}
        </Empty.Title>
        <Empty.Description>
          {#if data.restaurants.length}
            Try part of the name, or the slug printed on the restaurant's QR code.
          {:else}
            The first one you create gets a signup page, a QR code and a welcome campaign.
          {/if}
        </Empty.Description>
      </Empty.Header>
      {#if !data.restaurants.length}
        <Empty.Content>
          <Button href="/admin/restaurants/new" size="sm">
            <PlusIcon />
            New restaurant
          </Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  {/each}
</div>
