<script lang="ts">
  import { countOf, listAnd } from '#lib/format.js';
  import RestaurantCard from '#lib/components/admin/restaurant-card.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as InputGroup from '#lib/components/ui/input-group/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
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

<Seo title="Restaurants" description="CustomersFly administration." noindex />

<!-- The page's h1 leads; the jobs come straight under it, before the cards. -->
<SectionHeading title="Restaurants" level={1}>
  {#snippet description()}
    {#if needAttention > 0}
      <!-- Counted, not a ratio: the demo can never be in the numerator. -->
      {countOf(needAttention, 'restaurant')} still {needAttention === 1 ? 'needs' : 'need'} something
      before {needAttention === 1 ? 'it is' : 'they’re'} fully set up.
    {:else if data.restaurants.length}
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

<!-- First: this page is the last alert trigger, the one that fires when every schedule has stopped. -->
<section aria-labelledby="jobs-heading" class="mb-8">
  {#if jobsHealthy}
    <p class="flex items-start gap-2 text-sm text-pretty text-muted-foreground">
      <span class="mt-[0.4rem] size-2 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
      <span>
        <span id="jobs-heading" class="font-bold text-foreground">Scheduled jobs ran on time:</span>
        <span class="tabular-nums">{lastRuns}</span>.
      </span>
    </p>
  {:else}
    <Card.Root class="gap-0 p-6">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Card.Title id="jobs-heading">Scheduled jobs</Card.Title>
        <!-- Why silence is the signal lives in the handbook, not on every unhealthy render. -->
        <a
          href="/admin/handbook#daily-check"
          class="text-caption font-medium underline underline-offset-[3px]"
        >
          What these mean
        </a>
      </div>
      <ul class="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-3 sm:divide-x sm:divide-background">
        {#each data.jobs as job (job.job)}
          <li class="flex flex-col gap-1.5 sm:not-first:pl-5">
            <div class="flex items-start gap-2">
              <!-- The dot is decoration; the line beneath it carries the state. -->
              <span
                class={[
                  'mt-[0.4rem] size-2 shrink-0 rounded-full',
                  job.status === 'stale' && 'bg-destructive',
                  job.status === 'never' && 'border border-muted-foreground/60',
                  job.status === 'ok' && 'bg-primary'
                ]}
                aria-hidden="true"
              ></span>
              <p class="text-sm font-bold first-letter:uppercase">{job.label}</p>
            </div>
            <p class="pl-4 text-caption leading-relaxed tabular-nums">
              {#if job.status === 'stale'}
                <span class="font-medium text-destructive">Overdue</span>
                <span class="text-muted-foreground">· last success {job.ageLabel}</span>
              {:else if job.status === 'never'}
                <!-- Not red: on a fresh database this is the state before the first run. -->
                <span class="text-muted-foreground">No run recorded yet</span>
              {:else}
                <span class="text-muted-foreground">Ran {job.ageLabel}</span>
              {/if}
            </p>
          </li>
        {/each}
      </ul>
    </Card.Root>
  {/if}

  {#if agedOut}
    <!-- Not red: nothing failed, and there is no row to retry. The why is the handbook's. -->
    <p class="mt-3 text-sm text-pretty text-muted-foreground">
      <span class="font-bold text-foreground tabular-nums">{agedOut}</span> aged out of their
      sending window unsent in the last 24 hours.
      <a
        href="/admin/handbook#daily-check"
        class="font-medium text-foreground underline underline-offset-[3px]"
      >
        Why sends age out
      </a>
    </p>
  {/if}
</section>

{#if showFilter}
  <InputGroup.Root
    class="mb-4 min-h-11 rounded-xl border-2 border-input bg-card sm:max-w-xs dark:bg-card"
  >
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
  <div class="grid gap-4 lg:grid-cols-2">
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
            ? 'Try part of the name, or the slug printed on the restaurant’s QR code.'
            : 'The first one you create gets a signup page, a QR code and a welcome campaign.'}
        </Empty.Description>
      </Empty.Header>
      {#if !data.restaurants.length}
        <!-- Charcoal, not the lamp: the heading already carries the lit "New restaurant". -->
        <Empty.Content>
          <Button href="/admin/restaurants/new" variant="cta-charcoal" size="cta-sm">
            New restaurant
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  </Card.Root>
{/if}
