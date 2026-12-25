<script lang="ts">
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import DownloadIcon from '@lucide/svelte/icons/download';

  /** The printed things in one place: the signup code and the table card, download only. */
  let {
    slug,
    signupUrl,
    qrSvg,
    card,
    timezone,
  }: {
    slug: string;
    signupUrl: string;
    qrSvg: string;
    card: { ready: boolean; uploadedAt: Date | null };
    timezone: string;
  } = $props();

  let date = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' }),
  );
</script>

<Card.Root class="gap-0">
  <Card.Content
    class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-7"
  >
    <!-- Dark on white whatever the theme: many scanners reject an inverted code. -->
    <div class="self-start rounded-xl bg-white p-2.5 [&_svg]:block [&_svg]:size-full">
      {@html qrSvg}
    </div>

    <div class="flex min-w-0 flex-col gap-4">
      <Card.Title>Print</Card.Title>
      <ul class="flex flex-col divide-y divide-muted border-y border-muted">
        <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
          <div class="min-w-0">
            <p class="font-medium">Signup code</p>
            <p class="truncate font-mono text-caption text-muted-foreground" title={signupUrl}>
              {signupUrl}
            </p>
          </div>
          <Button href="/dashboard/{slug}/qr" download variant="cta-outline" size="cta-sm">
            <DownloadIcon data-icon="inline-start" />
            Download PNG
          </Button>
        </li>
        <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
          <div class="min-w-0">
            <p class="font-medium">Table card</p>
            <p class="text-caption text-muted-foreground tabular-nums">
              5.5&nbsp;×&nbsp;8.5&nbsp;in{#if card.ready && card.uploadedAt}
                &nbsp;· made {date.format(card.uploadedAt)}
              {/if}
            </p>
            {#if !card.ready}
              <p class="mt-1 text-caption leading-snug text-pretty text-muted-foreground">
                Your operator is designing it, and it appears here when it is ready. Until then, the
                signup code above prints on anything.
              </p>
            {/if}
          </div>
          {#if card.ready}
            <Button href="/dashboard/{slug}/qr/card" download variant="cta-outline" size="cta-sm">
              <DownloadIcon data-icon="inline-start" />
              Download PDF
            </Button>
          {/if}
        </li>
      </ul>
      <p class="text-caption leading-relaxed text-pretty text-muted-foreground">
        The code never changes, so anything printed keeps working.
      </p>
    </div>
  </Card.Content>
</Card.Root>
