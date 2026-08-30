<script lang="ts">
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import type { PageData } from './$types';

  // Display only, deliberately: this page has no actions. Everything done *to* a
  // restaurant — including inviting and removing its owners — belongs on the
  // restaurant's own page, which every row's name links to.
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
</script>

<Seo title="Admin" description="CustomersFly administration." noindex />

<Card.Root class="mb-6 {anyStale ? 'border-destructive/40' : ''}">
  <Card.Header>
    <Card.Title>Scheduled jobs</Card.Title>
    <Card.Description>
      The <span class="font-mono">customersfly-cron</span> worker drives all three. Each records
      itself here on every successful run, so silence is the only sign one has stopped — nothing
      else would show it.
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Job</Table.Head>
            <Table.Head>Last success</Table.Head>
            <Table.Head>Status</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.jobs as job (job.job)}
            <Table.Row>
              <Table.Cell class="font-medium">{job.label}</Table.Cell>
              <Table.Cell class="text-muted-foreground">
                {job.ageLabel ?? 'No run recorded yet'}
              </Table.Cell>
              <Table.Cell>
                {#if job.status === 'stale'}
                  <Badge variant="destructive" class="rounded-full">Overdue</Badge>
                {:else if job.status === 'never'}
                  <!-- Deliberately not red: on a fresh database this is simply
                       the state before the first run, and nothing distinguishes
                       it from a job that was never deployed. -->
                  <Badge variant="outline" class="rounded-full">Never run</Badge>
                {:else}
                  <Badge variant="secondary" class="rounded-full">Running</Badge>
                {/if}
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>

    <!-- Zero-suppressed on purpose: this card's whole design is that silence
         means healthy, and a permanent "0 aged out" would be the one line on it
         that says nothing. Not red either — nothing has failed, and the jobs
         above are what red means here. -->
    {#if agedOutTotal > 0}
      <p class="text-muted-foreground mt-4 text-sm">
        <span class="text-foreground font-medium">{agedOutSentence}</span> reached the end of the
        sending window unsent in the last 24 hours. Offers are entering the window faster than the
        sequence drains it — these guests have no failed row to retry, because no send was ever
        attempted.
      </p>
    {/if}
  </Card.Content>
</Card.Root>

<Card.Root>
  <Card.Header class="flex-row items-start justify-between gap-4">
    <div>
      <Card.Title>Restaurants</Card.Title>
      <Card.Description>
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
      </Card.Description>
    </div>
    <Button href="/admin/restaurants/new" size="sm">
      <PlusIcon />
      New restaurant
    </Button>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Restaurant</Table.Head>
            <Table.Head>Setup</Table.Head>
            <Table.Head>Activity</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.restaurants as r (r.id)}
            <!-- `align-top` has to go on every cell, not on the row:
                 Table.Cell hard-codes `align-middle`, which beats anything
                 inherited. Without it a restaurant with three gaps centres its
                 name and its activity against the tall Setup cell. -->
            <Table.Row>
              <Table.Cell class="align-top">
                <div class="flex items-center gap-2">
                  {#if r.logoKey}
                    <img
                      src="/logos/{r.logoKey}"
                      alt=""
                      class="size-7 shrink-0 rounded-full object-cover"
                    />
                  {/if}
                  <div>
                    <div class="flex items-center gap-2">
                      <a
                        href="/admin/restaurants/{r.id}"
                        class="font-medium underline-offset-2 hover:underline"
                      >
                        {r.name}
                      </a>
                      {#if r.isDemo}
                        <Badge variant="secondary" class="rounded-full">Demo</Badge>
                      {/if}
                      {#if r.pausedAt}
                        <Badge variant="destructive" class="rounded-full">Paused</Badge>
                      {/if}
                    </div>
                    <a href="/{r.slug}/vip" class="text-xs text-muted-foreground hover:underline">
                      /{r.slug}/vip
                    </a>
                  </div>
                </div>
              </Table.Cell>
              <Table.Cell class="align-top">
                <SetupGaps state={r.setup} />
              </Table.Cell>
              <Table.Cell class="align-top">
                {#if r.activity.vips === 0}
                  <span class="text-sm text-muted-foreground">No signups yet</span>
                {:else}
                  <div class="text-sm">
                    {r.activity.vips}
                    {r.activity.vips === 1 ? 'VIP' : 'VIPs'} · {r.activity.clicks} clicked
                  </div>
                  {#if r.activity.lastSignup}
                    <!-- Recency, not just volume: a restaurant with 400 VIPs and
                         nothing for two months is the row worth opening, and a
                         count alone never says so. -->
                    <div class="text-xs text-muted-foreground">
                      last signup {r.activity.lastSignup}
                    </div>
                  {/if}
                {/if}
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={3} class="text-center text-muted-foreground">
                No restaurants yet.
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Content>
</Card.Root>
