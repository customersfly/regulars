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

  /** The week's signups below which the line is left out. */
  const SPARKLINE_FLOOR = 5;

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
  // Below five a week the line is a flat floor and a spike, which says nothing the figure does not.
  let showLine = $derived(weekTotal >= SPARKLINE_FLOOR);
  // "Live" is narrow: not paused, not the demo, and nothing left to set up.
  let live = $derived(!paused && !r.isDemo && r.setup.kind === 'ready');
</script>

<!-- The same geometry on every card: name, then the status line, then a strip
     of three figures, the setup line and the doors. Twelve cards line up. -->
<Card.Root class="gap-4 p-5">
  <div class="flex items-start gap-3.5">
    <MarkTile name={r.name} logoKey={r.logoKey} accent={r.accent} />

    <div class="min-w-0 flex-1">
      <!-- The link truncates, not the heading, so the focus ring outside it is not clipped. -->
      <h2 class="flex text-xl font-bold">
        <a
          href="/admin/restaurants/{r.id}"
          class="min-w-0 truncate underline-offset-4 hover:underline">{r.name}</a
        >
      </h2>
      <!-- Under the name, so a long name never pushes the chips around. -->
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <p class="min-w-0 truncate font-mono text-caption text-muted-foreground">/{r.slug}</p>
        {#if r.isDemo}<Badge size="sm">Demo</Badge>{/if}
        {#if paused}
          <Badge size="sm" variant="alert">Paused</Badge>
        {:else if live}
          <Badge size="sm" variant="ink" lit>Live</Badge>
        {/if}
        <!-- Zero-suppressed; links straight to the worklist. -->
        {#if r.failedSends}
          <Badge size="sm" variant="alert" href="/admin/restaurants/{r.id}/sends">
            {countOf(r.failedSends, 'failed send')}
          </Badge>
        {/if}
      </div>
    </div>
  </div>

  <!-- Three fixed cells, figure over label, so every card's numbers sit at the same x. -->
  <dl class="grid grid-cols-3 divide-x divide-background">
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">VIPs</dt>
      <dd class="font-display text-2xl leading-none tabular-nums">
        {formatCount(r.activity.vips)}
      </dd>
    </div>
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">Last 7 days</dt>
      <dd class="flex items-end gap-2">
        <span class="font-display text-2xl leading-none tabular-nums">{formatCount(weekTotal)}</span
        >
        {#if showLine}
          <!-- aria-hidden inside; the figure beside it states the total. -->
          <span class="block h-6 w-full max-w-14 min-w-0 [&>svg]:h-full">
            <Sparkline values={r.activity.signupDays} form="line" />
          </span>
        {/if}
      </dd>
    </div>
    <div class="flex min-w-0 flex-col-reverse gap-1.5 px-4 first:pl-0">
      <dt class="text-caption text-muted-foreground">Clicked</dt>
      <dd class="font-display text-2xl leading-none tabular-nums">
        {formatCount(r.activity.clicks)}
      </dd>
    </div>
  </dl>

  {#if r.activity.quiet && r.activity.lastSignup}
    <!-- The nudge: said only when it is news, since the week's figure already covers a busy one. -->
    <p class="-mt-1.5 text-caption">Last signup {r.activity.lastSignup}</p>
  {/if}

  <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
    <h3 class="text-caption text-muted-foreground">Setup</h3>
    {#if r.setup.kind === 'demo'}
      <span class="text-caption text-muted-foreground">Not applicable</span>
    {:else if r.setup.kind === 'ready'}
      <Badge size="sm"><CheckIcon />Nothing outstanding</Badge>
    {:else}
      <ul class="flex flex-wrap gap-1.5" aria-label="Still to set up">
        {#each r.setup.gaps as gap (gap.key)}
          <li>
            <Badge size="sm" variant="off"><CircleAlertIcon />{gap.label}</Badge>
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
      Owner view<span class="sr-only">: {r.name} (opens in a new tab)</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
    <Button
      href={signupPath(r.slug)}
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Guest signup<span class="sr-only">: {r.name} (opens in a new tab)</span>
      <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
    </Button>
  </nav>
</Card.Root>
