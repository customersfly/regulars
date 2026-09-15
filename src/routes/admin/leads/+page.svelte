<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import MailIcon from '@lucide/svelte/icons/mail';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { monogramLetter } from '$lib/monogram';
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

<div class="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
  <div>
    <h2 class="font-display text-xl font-semibold">Demo leads</h2>
    <p class="mt-0.5 max-w-prose text-sm text-muted-foreground">
      Visitors who ticked "I run a restaurant" in the demo. Kept separately from demo guest data,
      and never purged.
    </p>
  </div>
  {#if data.leads.length}
    <Button href="/admin/leads/export" variant="outline" size="sm" download>
      <DownloadIcon />
      Export CSV
    </Button>
  {/if}
</div>

{#if data.leads.length}
  <div class="mb-6 inline-flex divide-x divide-border rounded-xl bg-card ring-1 ring-foreground/10">
    <div class="px-5 py-3">
      <p class="font-display text-2xl font-semibold">{data.leads.length}</p>
      <p class="text-xs text-muted-foreground">
        {data.leads.length === 1 ? 'lead' : 'leads'}, all time
      </p>
    </div>
    <div class="px-5 py-3">
      <p class="font-display text-2xl font-semibold">{thisWeek}</p>
      <p class="text-xs text-muted-foreground">in the last 7 days</p>
    </div>
  </div>

  {#if unalerted > 0}
    <Alert.Root variant="destructive" class="mb-4">
      <TriangleAlertIcon />
      <Alert.Title>
        {unalerted}
        {unalerted === 1 ? 'lead' : 'leads'} arrived without an alert reaching us
      </Alert.Title>
      <Alert.Description>
        The rows below were still captured, but nobody was told, so nothing has been followed up
        unless somebody opened this page.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Card.Root>
    <ul class="divide-y divide-border">
      {#each data.leads as lead (lead.id)}
        <li class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
          <!-- Both columns given a basis, so every row's addresses start at the same x. -->
          <div class="flex min-w-0 flex-1 basis-56 items-center gap-3">
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted font-display text-sm font-semibold text-foreground"
              aria-hidden="true"
            >
              {monogramLetter(lead.name)}
            </span>
            <div class="min-w-0">
              <p class="truncate font-medium">{lead.name}</p>
              <p class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                <span>
                  {lead.agoLabel} ·
                  <time datetime={lead.createdAt.toISOString()}>
                    {dateFormat.format(lead.createdAt)}
                  </time>
                </span>
                {#if lead.notifiedAt === null}
                  <span
                    class="flex items-center gap-1 rounded-full bg-destructive/10 px-1.5 font-medium text-destructive"
                  >
                    <TriangleAlertIcon class="size-3 shrink-0" aria-hidden="true" />
                    No alert sent
                  </span>
                {/if}
              </p>
            </div>
          </div>

          <div class="flex min-w-0 flex-[2] basis-72 flex-wrap items-center gap-2">
            <a
              href="mailto:{lead.email}"
              class="flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <MailIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="truncate">{lead.email}</span>
            </a>
            {#if lead.phone}
              <a
                href="tel:{lead.phone}"
                class="flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <PhoneIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                {lead.phone}
              </a>
            {:else}
              <span class="px-1 text-xs text-muted-foreground">No phone given</span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>
{:else}
  <p class="flex items-start gap-2 py-6 text-sm text-muted-foreground">
    <InboxIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span>
      No leads yet. A visitor lands here the moment they tick "I run a restaurant" on the demo
      signup, with their name, address and, if they gave one, their phone number.
    </span>
  </p>
{/if}
