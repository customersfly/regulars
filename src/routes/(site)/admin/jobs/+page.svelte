<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount } from '#lib/format.js';
  import LocalTime from '#lib/components/admin/local-time.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { getJobs, runHourlyNow } from './jobs.remote';

  const panel = $derived(await getJobs());

  const took = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

  // Each counter a job writes, said for a person. A flag (1 or 0) reads as a sentence.
  const WORDS: Record<string, (n: number) => string> = {
    swept: (n) => `${formatCount(n)} stuck ${n === 1 ? 'send' : 'sends'} set aside`,
    started: (n) => `${countOf(n, 'campaign')} started`,
    refused: (n) => `${countOf(n, 'campaign')} could not start`,
    resumed: (n) => `${countOf(n, 'stalled campaign')} restarted`,
    queued: (n) => `${formatCount(n)} ${n === 1 ? 'batch' : 'batches'} queued`,
    due: (n) => `${formatCount(n)} due`,
    sent: (n) => `${formatCount(n)} sent`,
    failed: (n) => `${formatCount(n)} failed`,
    skipped: (n) => `${formatCount(n)} no longer owed`,
    unsent: (n) => `${formatCount(n)} held for the next run`,
    rewards: (n) => `${countOf(n, 'referral reward')} issued`,
    errors: (n) => `${countOf(n, 'error')}, see the server log`,
    stopped: () => 'Stopped early, out of time or sends',
    written: (n) => `${countOf(n, 'review count')} read`,
    missing: (n) => `${formatCount(n)} not found on Google`,
    unconfigured: () => 'No Google Places key set',
    guests: (n) => `${countOf(n, 'demo guest')} deleted`,
    cleared: (n) => `${formatCount(n)} spent rate ${n === 1 ? 'limit' : 'limits'} cleared`,
    // How a queued batch ended.
    more: () => 'More to send',
    closed: () => 'No more to send',
    stalled: () => 'Nothing could go out yet',
    paused: () => 'Not sending while the restaurant or campaign is paused',
  };

  // Zeros say nothing; a run that counted nothing says so in words.
  const counted = (counts: Record<string, number>) =>
    Object.entries(counts)
      .filter(([, n]) => n !== 0)
      .map(([name, n]) => WORDS[name]?.(n) ?? `${name}: ${formatCount(n)}`)
      .join(' · ') || 'Nothing to do';
</script>

<Seo title="Jobs" description="When each scheduled job last ran." noindex />

<SectionHeading title="Jobs" level={1}>
  {#snippet description()}
    Follow-ups, birthdays and scheduled campaigns run once an hour when the schedule is on. Each job
    writes its last run here.
  {/snippet}
  {#snippet actions()}
    <form
      {...runHourlyNow.enhance(async ({ submit }) => {
        if (!(await submit())) return;
        const failed = runHourlyNow.result?.failed ?? 0;
        if (failed) toast.error(`${countOf(failed, 'job')} failed. The table says why.`);
        else toast.success('The hourly job ran. The table shows what it did.');
      })}
    >
      <Button type="submit" variant="cta" size="cta" pending={runHourlyNow.pending > 0}>
        {#if runHourlyNow.pending > 0}<Spinner data-icon="inline-start" />{/if}
        Run the hourly job now
      </Button>
    </form>
  {/snippet}
</SectionHeading>

{#if !panel.secretConfigured}
  <Alert.Root role="status" class="mb-6">
    <CircleAlertIcon />
    <Alert.Title>The schedule cannot reach this site yet</Alert.Title>
    <Alert.Description>
      Set <code class="font-mono">JOBS_SECRET</code> on the app and on the jobs Worker, then turn
      the schedule on in <code class="font-mono">workers/jobs/cloudflare.config.ts</code>. Until
      then, jobs run only from this page.
    </Alert.Description>
  </Alert.Root>
{/if}

<Card.Root class="mb-6 gap-2 p-6">
  <Card.Title>How campaigns send</Card.Title>
  <p class="text-small text-pretty text-muted-foreground">
    {#if panel.queueBound}
      Through the <code class="font-mono">SENDS</code> queue: each batch of a campaign queues the
      next, and the jobs Worker delivers them.
    {:else}
      Inline: no <code class="font-mono">SENDS</code> queue is bound here, or
      <code class="font-mono">JOBS_SECRET</code> or <code class="font-mono">ORIGIN</code> is unset,
      so “Send now” sends what it can straight away and the hourly job carries on with the rest.
    {/if}
  </p>
</Card.Root>

<Card.Root class="py-0">
  <Table.Root>
    <Table.Header>
      <Table.Row>
        <Table.Head>Job</Table.Head>
        <Table.Head>Last run</Table.Head>
        <Table.Head>Last success</Table.Head>
        <Table.Head>Took</Table.Head>
        <Table.Head>What it did</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each panel.jobs as job (job.job)}
        <Table.Row>
          <Table.Cell class="min-w-44 whitespace-normal">
            <span class="font-semibold">{job.job}</span>
            <span class="mt-0.5 block text-caption text-muted-foreground">{job.description}</span>
          </Table.Cell>
          <Table.Cell class="tabular-nums">
            {#if job.lastStartedAt}
              <LocalTime date={job.lastStartedAt} />
            {:else}
              Never
            {/if}
          </Table.Cell>
          <Table.Cell class="tabular-nums">
            {#if job.lastSucceededAt}
              <LocalTime date={job.lastSucceededAt} />
            {:else}
              Never
            {/if}
          </Table.Cell>
          <Table.Cell class="tabular-nums">
            {#if job.ms !== null}
              {took(job.ms)}
            {:else if job.lastStartedAt}
              <Badge variant="muted" size="sm">Running</Badge>
            {:else}
              <span class="sr-only">Not yet</span>
            {/if}
          </Table.Cell>
          <Table.Cell class="min-w-52 whitespace-normal">
            {#if job.lastError}
              <span class="flex flex-col items-start gap-1">
                <Badge variant="alert" size="sm"><CircleAlertIcon />Failed</Badge>
                <span class="text-caption">{job.lastError}</span>
              </span>
            {:else if job.lastCounts}
              <span class="text-small tabular-nums">{counted(job.lastCounts)}</span>
            {/if}
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</Card.Root>
