<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import Results from '$lib/components/dashboard/results.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // The restaurant's calendar, whatever zone the owner is reading from.
  let day = $derived(
    zonedDateFormat(data.stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

<div class="mx-auto w-full max-w-6xl px-4 pb-14 sm:px-6 sm:pb-20">
  <!-- The band says "paused"; this says what it means for the numbers. -->
  {#if data.restaurant.paused}
    <Alert.Root class="mt-7">
      <CirclePauseIcon />
      <Alert.Title>Automated messages are paused</Alert.Title>
      <Alert.Description>
        No welcome offers, reminders or birthday treats go out. Your signup page still collects
        VIPs, so signups keep climbing while clicks do not.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Results stats={data.stats} activity={data.activity} />

  <!-- The two printed things. Download only: an admin uploads the card, designed outside the app. -->
  <div class="mt-4 grid gap-4 lg:grid-cols-2">
    <Card.Root class="h-full">
      <Card.Content
        class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
      >
        <!-- The sheet's half-Letter shape, not its artwork: no PDF renderer runs on workerd. -->
        <div
          class="flex aspect-[5.5/8.5] flex-col items-center justify-center gap-2 self-start rounded-xl border-2 border-dashed border-border"
          aria-hidden="true"
        >
          <FileTextIcon class="size-6 text-muted-foreground" />
          <span class="text-[0.65rem] font-medium text-muted-foreground">5.5 × 8.5 in</span>
        </div>

        <div class="flex min-w-0 flex-col items-start gap-2.5">
          <h2 class="text-lg font-bold">Printable table card</h2>
          {#if data.card.ready}
            <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {#if data.card.madeAt}Made {day.format(new Date(data.card.madeAt))}.{/if}
              Reprint it any time; the code on it never changes.
            </p>
            <Button
              href="/dashboard/{data.restaurant.slug}/qr/pdf"
              download
              variant="cta-charcoal"
              size="cta-sm"
            >
              <DownloadIcon />
              Download card PDF
            </Button>
          {:else}
            <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
              Not ready yet. Ask us and we'll design one; the code beside it works meanwhile.
            </p>
          {/if}
        </div>
      </Card.Content>
    </Card.Root>

    <Card.Root class="h-full">
      <Card.Content
        class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
      >
        <!-- Dark on white whatever the theme: many scanners reject an inverted code. -->
        <div class="self-start rounded-xl bg-white p-2.5 [&_svg]:block [&_svg]:size-full">
          {@html data.qrSvg}
        </div>

        <div class="flex min-w-0 flex-col items-start gap-2.5">
          <h2 class="text-lg font-bold">Your signup code</h2>
          <p class="text-[0.8125rem] text-muted-foreground">
            Guests scan it to join at <span class="font-mono break-all">{data.signupUrl}</span>
          </p>
          <Button
            href="/dashboard/{data.restaurant.slug}/qr"
            download
            variant="cta-outline"
            size="cta-sm"
          >
            <DownloadIcon />
            Download PNG
          </Button>
        </div>
      </Card.Content>
    </Card.Root>
  </div>
</div>
