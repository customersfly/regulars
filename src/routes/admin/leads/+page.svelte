<script lang="ts">
  import { countOf, formatCount } from '$lib/format';
  import { monogramLetter } from '$lib/monogram';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Leads belong to no restaurant, so there is no local zone; UTC keeps SSR
  // and the browser agreeing.
  const dateFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });

  const WEEK_SECONDS = 7 * 24 * 3_600;
  let thisWeek = $derived(data.leads.filter((lead) => lead.ageSeconds < WEEK_SECONDS).length);
  // `notifiedAt` is our alert mail, not anything the lead received: a null
  // means the row arrived and nobody was told.
  let unalerted = $derived(data.leads.filter((lead) => lead.notifiedAt === null).length);
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<SectionHeading title="Demo leads">
  {#snippet description()}
    Visitors who ticked "I run a restaurant" in the demo. Kept separately from demo guest data, and
    never purged.
  {/snippet}
  {#snippet actions()}
    {#if data.leads.length}
      <Button href="/admin/leads/export" variant="cta-outline" size="cta-sm" download>
        <DownloadIcon data-icon="inline-start" />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

{#if data.leads.length}
  <!-- The all-time count is what this page is about, so it takes the lamp. -->
  <div class="mb-5 grid grid-cols-2 gap-4 sm:max-w-md">
    <div class="rounded-3xl bg-primary p-5 text-primary-foreground">
      <p class="font-display text-4xl">{formatCount(data.leads.length)}</p>
      <p class="mt-1.5 text-caption">
        {data.leads.length === 1 ? 'lead' : 'leads'}, all time
      </p>
    </div>
    <Card.Root class="gap-0 p-5">
      <p class="font-display text-4xl">{formatCount(thisWeek)}</p>
      <p class="mt-1.5 text-caption text-muted-foreground">in the last 7 days</p>
    </Card.Root>
  </div>

  {#if unalerted > 0}
    <div class="mb-5 rounded-xl bg-destructive/10 p-5">
      <p class="flex items-center gap-2 font-bold text-destructive">
        <TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
        {countOf(unalerted, 'lead')} arrived without an alert reaching us
      </p>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        The rows below were still captured, but nobody was told, so nothing has been followed up
        unless somebody opened this page.
      </p>
    </div>
  {/if}

  <Card.Root class="gap-0 p-5 sm:p-6">
    <ul class="divide-y divide-background">
      {#each data.leads as lead (lead.id)}
        <li class="flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 first:pt-0 last:pb-0">
          <!-- Both columns given a basis, so every row's addresses start at the same x. -->
          <div class="flex min-w-0 flex-1 basis-56 items-center gap-3.5">
            <span
              class="flex size-11 shrink-0 items-center justify-center rounded-full bg-background font-display text-lg"
              aria-hidden="true"
            >
              {monogramLetter(lead.name)}
            </span>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <p class="truncate font-bold">{lead.name}</p>
                {#if lead.notifiedAt === null}
                  <Badge variant="alert" size="sm"><TriangleAlertIcon />No alert sent</Badge>
                {/if}
              </div>
              <p class="mt-1 text-caption text-muted-foreground">
                {lead.agoLabel} ·
                <time datetime={lead.createdAt.toISOString()}>
                  {dateFormat.format(lead.createdAt)}
                </time>
              </p>
            </div>
          </div>

          <div class="flex min-w-0 basis-full flex-wrap items-center gap-2 sm:basis-auto">
            <Badge href="mailto:{lead.email}" class="max-w-full">
              <span class="truncate">{lead.email}</span>
            </Badge>
            {#if lead.phone}
              <Badge href="tel:{lead.phone}">{lead.phone}</Badge>
            {:else}
              <span class="text-caption text-muted-foreground">No phone given</span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>
{:else}
  <Card.Root class="p-8">
    <p class="flex items-start gap-2.5 text-small leading-relaxed text-muted-foreground">
      <InboxIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        No leads yet. A visitor lands here the moment they tick "I run a restaurant" on the demo
        signup, with their name, address and, if they gave one, their phone number.
      </span>
    </p>
  </Card.Root>
{/if}
