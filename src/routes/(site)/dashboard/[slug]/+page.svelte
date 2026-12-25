<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import DownloadsCard from '#lib/components/dashboard/downloads-card.svelte';
  import FirstRun from '#lib/components/dashboard/first-run.svelte';
  import { getResultsRange } from '#lib/components/dashboard/range.svelte.js';
  import Results from '#lib/components/dashboard/results.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import { getResults } from './results.remote';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const results = $derived(await getResults(data.restaurant.slug));
  const range = getResultsRange();

  let r = $derived(data.restaurant);
  // Before the first signup the page is about getting one. The demo never starts empty.
  let firstRun = $derived(results.stats.signups === 0 && !r.isDemo);
</script>

<Seo title="Results" description="How your VIP club is doing." noindex />

<div class="flex flex-col gap-4">
  <!-- The band says "paused"; this says what it means for the numbers. -->
  {#if r.paused}
    <Alert.Root role="status">
      <CirclePauseIcon />
      <Alert.Title>Automated messages are paused</Alert.Title>
      <Alert.Description>
        No welcome offers, reminders or birthday treats are going out. Your signup page still
        collects VIPs, so signups keep climbing, and offers already sent still work.
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if firstRun}
    <div>
      <FirstRun
        slug={r.slug}
        qrSvg={results.qrSvg}
        cardReady={results.card.ready}
        redemption={results.stats.redemption}
        hasPlaceId={results.stats.hasPlaceId}
      />
    </div>
  {:else}
    <div>
      <Results
        stats={results.stats}
        activity={results.activity}
        bind:range={range.key}
        rangeInBand
      />
    </div>
    <DownloadsCard
      slug={r.slug}
      signupUrl={results.signupUrl}
      qrSvg={results.qrSvg}
      card={results.card}
      timezone={results.stats.timezone}
    />
  {/if}
</div>
