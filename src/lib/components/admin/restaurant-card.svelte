<script lang="ts">
  import Chip from '$lib/components/admin/chip.svelte';
  import MarkTile from '$lib/components/admin/mark-tile.svelte';
  import RestaurantLinks from '$lib/components/admin/restaurant-links.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import type { SetupState } from '$lib/server/setup-state';

  // One restaurant in the admin list.
  interface Props {
    restaurant: {
      id: string;
      name: string;
      slug: string;
      logoKey: string | null;
      accent: string | null;
      pausedAt: Date | null;
      isDemo: boolean;
      setup: SetupState;
      failedSends: number;
      activity: {
        vips: number;
        clicks: number;
        lastSignup: string | null;
        quiet: boolean;
        /** One point per local day, oldest first; see `SPARK_DAYS`. */
        signupDays: readonly number[];
      };
    };
  }

  let { restaurant: r }: Props = $props();

  let paused = $derived(r.pausedAt !== null);
  // Summed from the series the line is drawn from, never sent beside it.
  let weekTotal = $derived(r.activity.signupDays.reduce((sum, n) => sum + n, 0));
  // "Live" is narrow: not paused, not the demo, and nothing left to set up.
  let live = $derived(!paused && !r.isDemo && r.setup.kind === 'ready');
</script>

<article class="flex flex-col gap-3.5 rounded-3xl bg-card p-5 shadow-hard">
  <div class="flex flex-wrap items-start gap-x-3.5 gap-y-3">
    <MarkTile name={r.name} logoKey={r.logoKey} accent={r.accent} size="md" />

    <div class="min-w-0 flex-1 basis-44">
      <div class="flex flex-wrap items-center gap-2">
        <a href="/admin/restaurants/{r.id}" class="min-w-0 underline-offset-4 hover:underline">
          <h3 class="truncate text-xl font-bold">{r.name}</h3>
        </a>
        {#if r.isDemo}
          <Chip>Demo</Chip>
        {/if}
        {#if paused}
          <Chip tone="alert">Paused</Chip>
        {:else if live}
          <Chip tone="ink">
            <span class="size-[7px] shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
            Live
          </Chip>
        {/if}
        <!-- Zero-suppressed; links straight to the worklist. -->
        {#if r.failedSends}
          <a href="/admin/restaurants/{r.id}/sends" class="underline-offset-4 hover:underline">
            <Chip tone="alert">
              {r.failedSends} failed {r.failedSends === 1 ? 'send' : 'sends'}
            </Chip>
          </a>
        {/if}
      </div>
      <p class="mt-1 truncate font-mono text-[13px] text-muted-foreground">/{r.slug}</p>
    </div>

    <div class="min-w-0 basis-full sm:basis-auto sm:text-right">
      {#if r.activity.vips === 0}
        <p class="text-[13px] text-muted-foreground">No signups yet</p>
      {:else}
        <!-- The sparkline is `aria-hidden` by contract, so the "N signups in
             the last 7 days" line below is what states its figure in text. -->
        <div class="flex items-center gap-2.5 sm:justify-end">
          <div class="w-16">
            <Sparkline values={r.activity.signupDays} form="line" />
          </div>
          <p class="font-display text-xl whitespace-nowrap">
            {r.activity.vips}
            {r.activity.vips === 1 ? 'VIP' : 'VIPs'}
          </p>
        </div>
        <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          {r.activity.clicks} clicked, all offers
        </p>
        <p class="text-[13px] leading-relaxed text-muted-foreground">
          {weekTotal}
          {weekTotal === 1 ? 'signup' : 'signups'} in the last 7 days{#if r.activity.lastSignup}
            <!-- A quiet restaurant loses the muting rather than gaining a colour: a nudge, not an alert. -->
            &nbsp;·
            <span class={r.activity.quiet ? 'text-foreground' : ''}>
              last signup {r.activity.lastSignup}
            </span>
          {/if}
        </p>
      {/if}
    </div>
  </div>

  <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
    <h4 class="text-[13px] text-muted-foreground">Setup</h4>
    <SetupGaps state={r.setup} variant="chips" />
  </div>

  <div class="mt-auto border-t border-background pt-3">
    <RestaurantLinks id={r.id} slug={r.slug} name={r.name} />
  </div>
</article>
