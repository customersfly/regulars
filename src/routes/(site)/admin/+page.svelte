<script lang="ts">
  import { countOf } from '#lib/format.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import RestaurantCard from '#lib/components/restaurant-card.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import { getConsole } from './admin.remote';

  const { restaurants, jobs } = $derived(await getConsole());

  let needAttention = $derived(
    restaurants.filter((r) => r.setup?.some((check) => check.missing)).length,
  );

  // UTC, so the server and the browser print the same line.
  const stamp = zonedDateFormat('UTC', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const when = (date: Date) => `${stamp.format(date)} UTC`;

  // The hourly jobs only: a queued campaign batch says nothing about the schedule.
  let lastRun = $derived(
    jobs
      .filter((job) => job.job !== 'send-batch')
      .map((job) => job.lastStartedAt)
      .filter((date): date is Date => date !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0],
  );
  let failing = $derived(jobs.filter((job) => job.lastError).length);
</script>

<Seo title="Restaurants" description="Restaurant administration." noindex />

<SectionHeading title="Restaurants" level={1}>
  {#snippet description()}
    {#if needAttention > 0}
      {countOf(needAttention, 'restaurant')} still
      {needAttention === 1 ? 'needs' : 'need'} something before
      {needAttention === 1 ? 'it is' : 'they’re'} fully set up.
    {:else if restaurants.length}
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

{#if restaurants.length}
  <div class="grid gap-4 lg:grid-cols-2">
    {#each restaurants as restaurant (restaurant.id)}
      <RestaurantCard {restaurant} />
    {/each}
  </div>
{:else}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>No restaurants yet</Empty.Title>
        <Empty.Description>
          The first one you create gets a signup page, a QR code and a welcome offer.
        </Empty.Description>
      </Empty.Header>
      <!-- Charcoal, not the lamp: the heading already carries the lit "New restaurant". -->
      <Empty.Content>
        <Button href="/admin/restaurants/new" variant="cta-charcoal" size="cta-sm">
          New restaurant
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </Empty.Content>
    </Empty.Root>
  </Card.Root>
{/if}

<!-- /admin/jobs owns the table; here only the last run and whether anything failed. -->
<p class="mt-10 text-small text-pretty text-muted-foreground">
  {#if lastRun}
    The hourly jobs last ran {when(lastRun)}.
  {:else}
    The hourly job has not run yet. Follow-ups run from it.
  {/if}
  {#if failing}{countOf(failing, 'job')} failed last time.{/if}
  <a href="/admin/jobs" class="font-medium text-foreground underline underline-offset-[3px]">
    See the jobs
  </a>
</p>
