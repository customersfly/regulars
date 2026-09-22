<script lang="ts">
  import RestaurantCard from '$lib/components/admin/restaurant-card.svelte';
  import { INK_BUTTON } from '$lib/components/admin/styles';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import SearchIcon from '@lucide/svelte/icons/search';
  import type { PageData } from './$types';

  // Display only: everything done to a restaurant belongs on its own page.
  let { data }: { data: PageData } = $props();

  // `null` is a count that could not be taken, not zero, so it stays out of the total.
  let agedOutTotal = $derived(
    (data.agedOut.reminders ?? 0) +
      (data.agedOut.reviewRequests ?? 0) +
      (data.agedOut.referralInvites ?? 0)
  );
  let agedOutSentence = $derived(
    [
      data.agedOut.reminders
        ? `${data.agedOut.reminders} reminder${data.agedOut.reminders === 1 ? '' : 's'}`
        : null,
      data.agedOut.reviewRequests
        ? `${data.agedOut.reviewRequests} review request${data.agedOut.reviewRequests === 1 ? '' : 's'}`
        : null,
      data.agedOut.referralInvites
        ? `${data.agedOut.referralInvites} referral invite${data.agedOut.referralInvites === 1 ? '' : 's'}`
        : null
    ]
      .filter(Boolean)
      // "a and b" for two, commas once there are three.
      .reduce((said, part, index, all) => {
        if (index === 0) return `${part}`;
        return `${said}${index === all.length - 1 ? ' and ' : ', '}${part}`;
      }, '')
  );

  let needAttention = $derived(data.restaurants.filter((r) => r.setup.kind === 'gaps').length);

  // Filtering appears only past a screenful.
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

<!-- The health strip leads: this page is the last trigger in the job-health
     ring, the only one that fires when all three schedules have stopped together. -->
<section class="mb-6 rounded-3xl bg-card p-6 shadow-hard">
  <h2 class="text-xl font-bold">Scheduled jobs</h2>
  <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
    The <span class="font-mono">customersfly-cron</span> worker drives all three. Each records itself
    here on every successful run, so silence is the only sign one has stopped. Nothing else would show
    it.
  </p>

  <div class="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-3 sm:divide-x sm:divide-background">
    {#each data.jobs as job (job.job)}
      <div class="flex flex-col gap-1.5 sm:not-first:pl-5">
        <div class="flex items-start gap-2">
          <!-- The dot is decoration; the line beneath it carries the state. -->
          {#if job.status === 'stale'}
            <span class="mt-[0.4rem] size-2 shrink-0 rounded-full bg-destructive" aria-hidden="true"
            ></span>
          {:else if job.status === 'never'}
            <span
              class="mt-[0.4rem] size-2 shrink-0 rounded-full border border-muted-foreground/60"
              aria-hidden="true"
            ></span>
          {:else}
            <span class="mt-[0.4rem] size-2 shrink-0 rounded-full bg-primary" aria-hidden="true"
            ></span>
          {/if}
          <p class="text-sm font-bold first-letter:uppercase">{job.label}</p>
        </div>
        <p class="text-[13px] leading-relaxed">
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
      </div>
    {/each}
  </div>

  <!-- Zero-suppressed: silence means healthy. Not red either, since nothing has failed. -->
  {#if agedOutTotal > 0}
    <p
      class="mt-5 border-t border-background pt-4 text-[13px] leading-relaxed text-muted-foreground"
    >
      <span class="font-bold text-foreground">{agedOutSentence}</span> reached the end of the sending
      window unsent in the last 24 hours. Offers are entering the window faster than the sequence drains
      it. These guests have no failed row to retry, because no send was ever attempted.
    </p>
  {/if}
</section>

<SectionHeading title="Restaurants">
  {#snippet description()}
    {#if needAttention > 0}
      <!-- Counted, not a ratio: the demo can never be in the numerator. -->
      {needAttention}
      {needAttention === 1 ? 'restaurant' : 'restaurants'} still {needAttention === 1
        ? 'needs'
        : 'need'} something before {needAttention === 1 ? 'it is' : "they're"} fully set up.
    {:else}
      Every restaurant account, what it still needs, and whether guests are actually using it.
    {/if}
  {/snippet}
  {#snippet actions()}
    <Button href="/admin/restaurants/new" variant="cta" size="cta">
      New restaurant
      <ArrowRightIcon />
    </Button>
  {/snippet}
</SectionHeading>

{#if showFilter}
  <div class="mb-4 max-w-sm">
    <div
      class="flex min-h-12 items-center gap-2.5 rounded-3xl border-2 border-card bg-card px-3.5 focus-within:border-ring"
    >
      <SearchIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        bind:value={query}
        type="search"
        placeholder="Filter by name or slug"
        aria-label="Filter restaurants"
        class="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
      />
    </div>
    <p class="sr-only" role="status">
      {shown.length} of {data.restaurants.length} restaurants shown
    </p>
  </div>
{/if}

<div class="grid gap-4 md:grid-cols-2">
  {#each shown as restaurant (restaurant.id)}
    <RestaurantCard {restaurant} />
  {:else}
    <div class="rounded-3xl bg-card p-8 text-center shadow-hard md:col-span-2">
      <h3 class="text-xl font-bold">
        {data.restaurants.length ? 'Nothing matches that' : 'No restaurants yet'}
      </h3>
      <p class="mx-auto mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
        {#if data.restaurants.length}
          Try part of the name, or the slug printed on the restaurant's QR code.
        {:else}
          The first one you create gets a signup page, a QR code and a welcome campaign.
        {/if}
      </p>
      {#if !data.restaurants.length}
        <!-- Charcoal, not the lamp: the heading above already carries the lit
             "New restaurant", and this is the same door a second time. -->
        <div class="mt-5 flex justify-center">
          <Button href="/admin/restaurants/new" variant="ghost" size="cta-sm" class={INK_BUTTON}>
            New restaurant
            <ArrowRightIcon />
          </Button>
        </div>
      {/if}
    </div>
  {/each}
</div>
