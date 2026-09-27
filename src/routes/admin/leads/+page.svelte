<script lang="ts">
  import { countOf, formatCount } from '$lib/format';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import DownloadIcon from '@lucide/svelte/icons/download';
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
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<SectionHeading title="Demo leads">
  {#snippet description()}
    {#if data.leads.length}
      {countOf(data.leads.length, 'lead')}, {formatCount(thisWeek)} in the last 7 days.
    {/if}
    Visitors who ticked "I run a restaurant" in the demo, kept apart from demo guests and never purged.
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

<Card.Root>
  {#if data.leads.length}
    <Card.Content>
      <ul class="flex flex-col divide-y divide-background">
        {#each data.leads as lead (lead.id)}
          <li class="flex flex-col gap-1 py-3.5 text-sm first:pt-0 last:pb-0">
            <p class="flex flex-wrap items-center gap-2">
              <span class="font-semibold">{lead.name}</span>
              <!-- `notifiedAt` is our alert mail: null means nobody was told this lead arrived. -->
              {#if lead.notifiedAt === null}
                <Badge variant="alert" size="sm">No alert sent</Badge>
              {/if}
            </p>
            <p class="flex flex-wrap gap-x-3">
              <a href="mailto:{lead.email}" class="break-all underline underline-offset-2">
                {lead.email}
              </a>
              {#if lead.phone}
                <a href="tel:{lead.phone}" class="underline underline-offset-2">{lead.phone}</a>
              {/if}
            </p>
            <p class="text-[13px] text-muted-foreground">
              {lead.agoLabel} ·
              <time datetime={lead.createdAt.toISOString()}
                >{dateFormat.format(lead.createdAt)}</time
              >
            </p>
          </li>
        {/each}
      </ul>
    </Card.Content>
  {:else}
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>No leads yet</Empty.Title>
        <Empty.Description>
          A visitor lands here when they tick "I run a restaurant" on the demo signup.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {/if}
</Card.Root>
