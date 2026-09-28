<script lang="ts">
  import { countOf, formatCount } from '$lib/format';
  import { signupPath } from '$lib/guest-links';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import MarkTile from '$lib/components/admin/mark-tile.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import type { SetupState } from '$lib/server/setup-state';

  // One restaurant in the admin list: what it is, how it is doing, what it
  // still needs, and its three doors.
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
        /** One point per local day, oldest first. */
        signupDays: readonly number[];
      };
    };
  }

  let { restaurant: r }: Props = $props();

  let paused = $derived(r.pausedAt !== null);
  // Summed from the series the line is drawn from, so the two cannot disagree.
  let weekTotal = $derived(r.activity.signupDays.reduce((sum, n) => sum + n, 0));
  // "Live" is narrow: not paused, not the demo, and nothing left to set up.
  let live = $derived(!paused && !r.isDemo && r.setup.kind === 'ready');
</script>

<Card.Root class="gap-3.5 p-5">
  <div class="flex flex-wrap items-start gap-x-3.5 gap-y-3">
    <MarkTile name={r.name} logoKey={r.logoKey} accent={r.accent} />

    <div class="min-w-0 flex-1 basis-44">
      <div class="flex flex-wrap items-center gap-2">
        <a href="/admin/restaurants/{r.id}" class="min-w-0 underline-offset-4 hover:underline">
          <h3 class="truncate text-xl font-bold">{r.name}</h3>
        </a>
        {#if r.isDemo}<Badge>Demo</Badge>{/if}
        {#if paused}
          <Badge variant="alert">Paused</Badge>
        {:else if live}
          <Badge variant="ink" lit>Live</Badge>
        {/if}
        <!-- Zero-suppressed; links straight to the worklist. -->
        {#if r.failedSends}
          <Badge variant="alert" href="/admin/restaurants/{r.id}/sends">
            {countOf(r.failedSends, 'failed send')}
          </Badge>
        {/if}
      </div>
      <p class="mt-1 truncate font-mono text-caption text-muted-foreground">/{r.slug}</p>
    </div>

    <div class="min-w-0 basis-full sm:basis-auto sm:text-right">
      {#if r.activity.vips === 0}
        <p class="text-caption text-muted-foreground">No signups yet</p>
      {:else}
        <!-- The sparkline is aria-hidden; the "in the last 7 days" line states its figure. -->
        <div class="flex items-center gap-2.5 sm:justify-end">
          <div class="w-16"><Sparkline values={r.activity.signupDays} form="line" /></div>
          <p class="font-display text-xl whitespace-nowrap">{countOf(r.activity.vips, 'VIP')}</p>
        </div>
        <p class="mt-1 text-caption leading-relaxed text-muted-foreground">
          {formatCount(r.activity.clicks)} clicked, all offers
        </p>
        <p class="text-caption leading-relaxed text-muted-foreground">
          {countOf(weekTotal, 'signup')} in the last 7 days{#if r.activity.lastSignup}
            <!-- A quiet restaurant loses the muting rather than gaining a colour: a nudge, not an alert. -->
            &nbsp;·
            <span class={[r.activity.quiet && 'text-foreground']}>
              last signup {r.activity.lastSignup}
            </span>
          {/if}
        </p>
      {/if}
    </div>
  </div>

  <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
    <h4 class="text-caption text-muted-foreground">Setup</h4>
    {#if r.setup.kind === 'demo'}
      <span class="text-caption text-muted-foreground">Not applicable</span>
    {:else if r.setup.kind === 'ready'}
      <Badge size="sm"><CheckIcon class="size-3.5" />Nothing outstanding</Badge>
    {:else}
      <ul class="flex flex-wrap gap-1.5" aria-label="Still to set up">
        {#each r.setup.gaps as gap (gap.key)}
          <li>
            <Badge size="sm" variant="off"><CircleAlertIcon class="size-3.5" />{gap.label}</Badge>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <nav
    class="mt-auto flex flex-wrap items-center gap-2 border-t border-background pt-3"
    aria-label="Open {r.name}"
  >
    <Button href="/admin/restaurants/{r.id}" variant="cta-charcoal" size="cta-sm">
      Manage<span class="sr-only">: {r.name}</span>
    </Button>
    <Button
      href="/dashboard/{r.slug}"
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Owner view<span class="sr-only">: {r.name}</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
    <Button
      href={signupPath(r.slug)}
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Guest signup<span class="sr-only">: {r.name}</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
  </nav>
</Card.Root>
