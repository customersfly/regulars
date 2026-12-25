<script lang="ts">
  import { formatCount, formatPercent } from '#lib/format.js';
  import type { SourceRow } from '#lib/dashboard/sources.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Table from '#lib/components/ui/table/index.js';

  /** Signups by where they scanned, for the range. A table: one hue cannot carry a series each. */
  let { rows, rangeLabel }: { rows: readonly SourceRow[]; rangeLabel: string } = $props();
</script>

<Card.Root class="gap-3">
  <Card.Header>
    <Card.Title level={3}>Signups by source</Card.Title>
    <Card.Description class="leading-relaxed text-pretty">
      Guests who joined in the last {rangeLabel}, by where they scanned the code, and how many have
      used their welcome gift since.
    </Card.Description>
  </Card.Header>
  <Card.Content class="overflow-x-auto">
    <Table.Root>
      <Table.Header class="[&_tr]:border-muted">
        <Table.Row>
          <Table.Head class="py-2.5 pr-3 pl-0">Source</Table.Head>
          <Table.Head class="px-3 py-2.5 text-end">Signups</Table.Head>
          <Table.Head class="px-3 py-2.5 text-end">Used</Table.Head>
          <Table.Head class="py-2.5 pr-0 pl-3 text-end">Rate</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each rows as row (row.key)}
          <Table.Row class="border-muted hover:bg-transparent">
            <Table.Head
              scope="row"
              class="py-2.5 pr-3 pl-0 text-sm font-normal whitespace-normal text-foreground"
            >
              {row.name}
              {#if row.retired}
                <Badge variant="muted" size="sm" class="ms-1.5 align-middle">Retired</Badge>
              {/if}
            </Table.Head>
            <Table.Cell class="px-3 py-2.5 text-end tabular-nums">
              {formatCount(row.signups)}
            </Table.Cell>
            <Table.Cell class="px-3 py-2.5 text-end tabular-nums">
              {formatCount(row.used)}
            </Table.Cell>
            <Table.Cell class="py-2.5 pr-0 pl-3 text-end tabular-nums">
              {#if row.rate === null}
                <span class="text-muted-foreground">Not yet</span>
              {:else}
                {formatPercent(row.rate)}
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Content>
</Card.Root>
