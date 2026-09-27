<script lang="ts">
  import { countOf, listAnd } from '$lib/format';
  import RestaurantCard from '$lib/components/admin/restaurant-card.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import * as InputGroup from '$lib/components/ui/input-group';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import SearchIcon from '@lucide/svelte/icons/search';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Healthy is one quiet line; a job that is overdue or never ran opens the list.
  let jobsHealthy = $derived(data.jobs.every((job) => job.status === 'ok'));
  let lastRuns = $derived(listAnd(data.jobs.map((job) => `${job.label} ${job.ageLabel}`)));

  const AGED_OUT_NOUNS = [
    ['reminders', 'reminder'],
    ['reviewRequests', 'review request'],
    ['referralInvites', 'referral invite']
  ] as const;

  // Zero and `null` (a count that could not be taken) both say nothing.
  let agedOut = $derived(
    listAnd(
      AGED_OUT_NOUNS.flatMap(([field, noun]) => {
        const n = data.agedOut[field];
        return n ? [countOf(n, noun)] : [];
      })
    )
  );

  let needAttention = $derived(data.restaurants.filter((r) => r.setup.kind === 'gaps').length);

  // Filtering appears only past a screenful.
  let query = $state('');
  let showFilter = $derived(data.restaurants.length > 6);
  let needle = $derived(query.trim().toLowerCase());
  let shown = $derived(
    needle
      ? data.restaurants.filter(
          (r) => r.name.toLowerCase().includes(needle) || r.slug.includes(needle)
        )
      : data.restaurants
  );
</script>

<Seo title="Admin" description="CustomersFly administration." noindex />

<!-- First: this page is the last alert trigger, the one that fires when every schedule has stopped. -->
<section aria-labelledby="jobs-heading" class="mb-8">
  {#if jobsHealthy}
    <p class="flex items-start gap-2 text-sm text-muted-foreground">
      <CircleCheckIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        <span id="jobs-heading" class="font-bold text-foreground">Scheduled jobs ran on time:</span>
        {lastRuns}.
      </span>
    </p>
  {:else}
    <Card.Root>
      <Card.Header>
        <Card.Title id="jobs-heading" class="text-lg font-bold">Scheduled jobs</Card.Title>
        <Card.Description>
          Each job records every successful run. Silence is the only sign one has stopped.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <ul class="flex flex-col divide-y divide-background">
          {#each data.jobs as job (job.job)}
            <li class="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <span class="text-sm font-semibold first-letter:uppercase">{job.label}</span>
              {#if job.status === 'stale'}
                <span class="text-sm font-semibold text-destructive">
                  Overdue · last success {job.ageLabel}
                </span>
              {:else if job.status === 'never'}
                <!-- Not red: on a fresh database this is the state before the first run. -->
                <span class="text-sm text-muted-foreground">No run recorded yet</span>
              {:else}
                <span class="text-sm text-muted-foreground">Ran {job.ageLabel}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </Card.Content>
    </Card.Root>
  {/if}

  {#if agedOut}
    <!-- Not red: nothing failed, and there is no row to retry. -->
    <p class="mt-3 text-sm text-muted-foreground">
      <span class="font-bold text-foreground">{agedOut}</span> reached the end of the sending window unsent
      in the last 24 hours. Offers are entering the window faster than the sequence drains it.
    </p>
  {/if}
</section>

<SectionHeading title="Restaurants">
  {#snippet description()}
    {#if needAttention > 0}
      {countOf(needAttention, 'restaurant')} still {needAttention === 1 ? 'needs' : 'need'} setting up.
    {:else}
      Every restaurant is fully set up.
    {/if}
  {/snippet}
  {#snippet actions()}
    <Button href="/admin/restaurants/new" variant="cta" size="cta">
      New restaurant
      <ArrowRightIcon data-icon="inline-end" />
    </Button>
  {/snippet}
</SectionHeading>

{#if showFilter}
  <InputGroup.Root class="mb-4 min-h-12 rounded-xl border-2 border-card bg-card sm:max-w-xs">
    <InputGroup.Addon>
      <SearchIcon />
    </InputGroup.Addon>
    <InputGroup.Input
      bind:value={query}
      type="search"
      placeholder="Filter by name or slug"
      aria-label="Filter restaurants"
    />
  </InputGroup.Root>
  <p class="sr-only" role="status">{shown.length} of {data.restaurants.length} restaurants shown</p>
{/if}

{#if shown.length}
  <div class="grid gap-4 md:grid-cols-2">
    {#each shown as restaurant (restaurant.id)}
      <RestaurantCard {restaurant} />
    {/each}
  </div>
{:else}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>
          {data.restaurants.length ? 'Nothing matches that' : 'No restaurants yet'}
        </Empty.Title>
        <Empty.Description>
          {data.restaurants.length
            ? "Try part of the name, or the slug on the restaurant's QR code."
            : 'Each one gets a signup page, a QR code and a welcome campaign.'}
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  </Card.Root>
{/if}
