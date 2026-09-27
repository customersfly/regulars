<script lang="ts">
  import { countOf, formatCount } from '$lib/format';
  import { signupPath } from '$lib/guest-links';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import MarkTile from '$lib/components/admin/mark-tile.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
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

  // Summed from the series the line is drawn from, so the two cannot disagree.
  let weekTotal = $derived(r.activity.signupDays.reduce((sum, n) => sum + n, 0));
</script>

<Card.Root>
  <Card.Header class="flex flex-wrap items-start gap-3.5">
    <MarkTile name={r.name} logoKey={r.logoKey} accent={r.accent} />
    <div class="min-w-0 flex-1">
      <Card.Title class="truncate text-xl font-bold">{r.name}</Card.Title>
      <Card.Description class="truncate font-mono text-[13px]">/{r.slug}</Card.Description>
    </div>
    <div class="flex flex-wrap gap-1.5">
      {#if r.isDemo}<Badge>Demo</Badge>{/if}
      {#if r.pausedAt}<Badge variant="alert">Paused</Badge>{/if}
      {#if r.failedSends}
        <Badge variant="alert" href="/admin/restaurants/{r.id}/sends">
          {countOf(r.failedSends, 'failed send')}
        </Badge>
      {/if}
    </div>
  </Card.Header>

  <Card.Content class="flex flex-col gap-3">
    {#if r.activity.vips === 0}
      <p class="text-[13px] text-muted-foreground">No signups yet</p>
    {:else}
      <!-- The sparkline is aria-hidden; the line under it states its figure. -->
      <div class="flex items-center gap-3">
        <p class="font-display text-2xl">{countOf(r.activity.vips, 'VIP')}</p>
        <div class="w-16"><Sparkline values={r.activity.signupDays} form="line" /></div>
      </div>
      <p class="text-[13px] text-muted-foreground">
        {formatCount(weekTotal)} in the last 7 days · {countOf(r.activity.clicks, 'click')}
        {#if r.activity.lastSignup}
          · <span class={[r.activity.quiet && 'text-foreground']}>
            last signup {r.activity.lastSignup}
          </span>
        {/if}
      </p>
    {/if}
    {#if r.setup.kind === 'gaps'}
      <ul class="flex flex-wrap gap-1.5" aria-label="Still to set up">
        {#each r.setup.gaps as gap (gap.key)}
          <li>
            <Badge size="sm" variant="off"><CircleAlertIcon />{gap.label}</Badge>
          </li>
        {/each}
      </ul>
    {/if}
  </Card.Content>

  <Card.Content class="mt-auto flex flex-wrap gap-2">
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
      <ExternalLinkIcon data-icon="inline-end" />
    </Button>
    <Button
      href={signupPath(r.slug)}
      target="_blank"
      rel="noopener"
      variant="cta-outline"
      size="cta-sm"
    >
      Guest signup<span class="sr-only">: {r.name}</span>
      <ExternalLinkIcon data-icon="inline-end" />
    </Button>
  </Card.Content>
</Card.Root>
