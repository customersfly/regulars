<script lang="ts">
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import RestaurantLinks from '$lib/components/admin/restaurant-links.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
  import type { SetupState } from '$lib/server/setup-state';

  // One restaurant in the admin list.
  interface Props {
    restaurant: {
      id: string;
      name: string;
      slug: string;
      logoKey: string | null;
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

<Card.Root class={paused ? 'ring-destructive/30' : ''}>
  <Card.Content class="flex flex-wrap items-start gap-x-3 gap-y-2">
    <BrandMark name={r.name} logoKey={r.logoKey} size="sm" class="ring-offset-2 ring-offset-card" />
    <div class="min-w-0 flex-1 basis-48">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <a
          href="/admin/restaurants/{r.id}"
          class="font-display text-lg leading-tight font-semibold underline-offset-4 hover:underline"
        >
          {r.name}
        </a>
        {#if r.isDemo}
          <Badge variant="secondary" class="rounded-full">Demo</Badge>
        {/if}
        <!-- Zero-suppressed; links straight to the worklist. -->
        {#if r.failedSends}
          <a
            href="/admin/restaurants/{r.id}/sends"
            class="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-medium text-destructive underline-offset-4 hover:underline"
          >
            <MailWarningIcon class="size-3.5" aria-hidden="true" />
            {r.failedSends} failed {r.failedSends === 1 ? 'send' : 'sends'}
          </a>
        {/if}
        {#if paused}
          <Badge variant="destructive" class="rounded-full">Paused</Badge>
        {:else if live}
          <Badge variant="outline" class="gap-1.5 rounded-full font-normal">
            <span class="size-1.5 rounded-full bg-primary-ink" aria-hidden="true"></span>
            Live
          </Badge>
        {/if}
      </div>
      <p class="truncate font-mono text-xs text-muted-foreground">/{r.slug}</p>
    </div>

    <div class="flex shrink-0 items-center gap-3">
      {#if r.activity.vips === 0}
        <p class="text-sm text-muted-foreground">No signups yet</p>
      {:else}
        <!-- The sparkline is `aria-hidden` by contract, so the "N signups in
             the last 7 days" line below is what states its figure in text. -->
        <div class="w-16 sm:w-20">
          <Sparkline values={r.activity.signupDays} form="line" />
        </div>
        <!-- `min-w-40` so every card's sparkline starts at the same offset. -->
        <div class="min-w-40 sm:text-right">
          <p class="flex flex-wrap items-baseline gap-x-3 sm:justify-end">
            <span>
              <span class="font-display text-xl font-semibold">{r.activity.vips}</span>
              <span class="text-xs text-muted-foreground">
                {r.activity.vips === 1 ? 'VIP' : 'VIPs'}
              </span>
            </span>
            <span>
              <span class="font-display text-xl font-semibold">{r.activity.clicks}</span>
              <span class="text-xs text-muted-foreground">clicked, all offers</span>
            </span>
          </p>
          <p class="text-xs text-muted-foreground">
            {weekTotal}
            {weekTotal === 1 ? 'signup' : 'signups'} in the last 7 days
          </p>
          {#if r.activity.lastSignup}
            <!-- A quiet restaurant loses the muting rather than gaining a colour: a nudge, not an alert. -->
            <p class="text-xs {r.activity.quiet ? 'text-foreground' : 'text-muted-foreground'}">
              last signup {r.activity.lastSignup}
            </p>
          {/if}
        </div>
      {/if}
    </div>
  </Card.Content>

  <Card.Content class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
    <h3 class="text-sm font-medium text-muted-foreground">Setup</h3>
    <SetupGaps state={r.setup} variant="chips" />
  </Card.Content>

  <Card.Footer class="bg-transparent py-3">
    <RestaurantLinks id={r.id} slug={r.slug} name={r.name} />
  </Card.Footer>
</Card.Root>
