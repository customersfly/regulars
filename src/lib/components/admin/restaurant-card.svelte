<script lang="ts">
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import RestaurantLinks from '$lib/components/admin/restaurant-links.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import Sparkline from '$lib/components/dashboard/sparkline.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
  import type { SetupState } from '$lib/server/setup-state';

  /**
   * One restaurant in the admin list.
   *
   * A card rather than a table row because a restaurant is not three columns
   * of the same kind of fact: it is an identity, a checklist and a set of
   * doors, and the doors are the part a row could never hold — three labelled
   * destinations do not fit in a cell, which is why the table only ever
   * offered two of them unlabelled.
   *
   * The mark is the guest's own `brand-mark`, logo or monogram, not a bare
   * image element that vanishes for a restaurant without a logo — an admin scanning
   * this list is looking for a restaurant they know by its sign, and half the
   * list having no mark at all is what made every row look alike.
   */
  interface Props {
    restaurant: {
      id: string;
      name: string;
      slug: string;
      logoKey: string | null;
      pausedAt: Date | null;
      isDemo: boolean;
      setup: SetupState;
      /** Messages that never reached a guest — the one number on this list that is an alarm. */
      failedSends: number;
      activity: {
        vips: number;
        clicks: number;
        lastSignup: string | null;
        quiet: boolean;
        /** One point per local day, oldest first — see `SPARK_DAYS`. */
        signupDays: readonly number[];
      };
    };
  }

  let { restaurant: r }: Props = $props();

  let paused = $derived(r.pausedAt !== null);
  // Summed from the series the line is drawn from, never sent beside it: a
  // caption computed separately is a caption that can contradict its own chart.
  let weekTotal = $derived(r.activity.signupDays.reduce((sum, n) => sum + n, 0));
  // "Live" is deliberately narrow: not paused, not the demo, and nothing left
  // to finish. Anything else already carries the badge or the chips that say
  // what it is, and a green light over a restaurant with no ordering site
  // would be the one label on this page that lies.
  let live = $derived(!paused && !r.isDemo && r.setup.kind === 'ready');
</script>

<Card.Root class={paused ? 'ring-destructive/30' : ''}>
  <Card.Content class="flex flex-wrap items-start gap-x-3 gap-y-2">
    <BrandMark
      name={r.name}
      logoKey={r.logoKey}
      class="size-11 text-lg ring-offset-2 ring-offset-card"
    />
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
        <!-- Zero-suppressed, like the rail's count on the restaurant's own
             pages: "0 failed sends" is a number nobody needs. It is a link
             straight to the worklist, since that is the only thing to do
             about it. -->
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

    <!-- Volume shares the top line with the name rather than sitting in a
         column of its own below it. They are the two things this list is
         scanned for — which restaurant, and whether anything is happening —
         and splitting them over two rows left a wide empty gutter between a
         checklist and a number neither of which needed the room. -->
    <div class="flex shrink-0 items-center gap-3">
      {#if r.activity.vips === 0}
        <p class="text-sm text-muted-foreground">No signups yet</p>
      {:else}
        <!-- The shape of the week, beside the numbers rather than under them.
             It is `aria-hidden` decoration by contract, so every value in it
             has to be stated in text somewhere — which is what the "N signups
             in the last 7 days" line below is for, and why that line is not
             optional. A restaurant with a quiet week gets a flat line along the
             floor, deliberately: no signups is a fact about the week, not a
             missing series. -->
        <div class="w-16 sm:w-20">
          <Sparkline values={r.activity.signupDays} form="line" />
        </div>
        <!-- A floor under the text block, so the line beside it starts at the
             same offset on every card. Left to size themselves the two columns
             shift together with the width of each restaurant's numbers, and a
             row of sparklines that do not share a left edge cannot be compared
             down the page — which is the only thing a row of them is for. -->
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
            <!-- Recency, not just volume: a restaurant with 400 VIPs and
                 nothing for two months is the row worth opening, and a count
                 alone never says so — the week above it would read as zero
                 either way, whether the last guest arrived in June or eight
                 days ago. A quiet one loses the muting rather than gaining a
                 colour: it is a nudge to read the line, not an alert, and there
                 is no threshold here anybody is meant to act on. -->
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
