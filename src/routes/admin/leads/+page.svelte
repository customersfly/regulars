<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Leads belong to no restaurant, so there is no local zone to pin their
  // capture dates to; UTC keeps SSR and every viewer's browser agreeing.
  const dateFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<Card.Root>
  <Card.Header class="flex-row items-start justify-between gap-4">
    <div>
      <Card.Title>Demo leads</Card.Title>
      <Card.Description>
        Visitors who ticked "I run a restaurant" in the demo. Kept separately from demo guest data,
        and never purged.
      </Card.Description>
    </div>
    {#if data.leads.length}
      <Button href="/admin/leads/export" variant="outline" size="sm" download>
        <DownloadIcon />
        CSV
      </Button>
    {/if}
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Name</Table.Head>
            <Table.Head>Email</Table.Head>
            <Table.Head>Phone</Table.Head>
            <Table.Head>Captured</Table.Head>
            <Table.Head>Notified</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.leads as lead (lead.id)}
            <Table.Row>
              <Table.Cell class="font-medium">{lead.name}</Table.Cell>
              <Table.Cell>
                <a href="mailto:{lead.email}" class="underline underline-offset-2">{lead.email}</a>
              </Table.Cell>
              <Table.Cell>
                {#if lead.phone}
                  <a href="tel:{lead.phone}" class="underline underline-offset-2">{lead.phone}</a>
                {:else}
                  <span class="text-muted-foreground">—</span>
                {/if}
              </Table.Cell>
              <Table.Cell>{dateFormat.format(lead.createdAt)}</Table.Cell>
              <Table.Cell>
                {#if lead.notifiedAt}
                  <Badge variant="secondary" class="rounded-full">Sent</Badge>
                {:else}
                  <span class="text-sm text-muted-foreground">Not sent</span>
                {/if}
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={5} class="text-center text-muted-foreground">
                No leads yet.
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Content>
</Card.Root>
