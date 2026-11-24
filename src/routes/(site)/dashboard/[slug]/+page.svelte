<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import Results from '#lib/components/dashboard/results.svelte';
  import { getResultsRange } from '#lib/components/dashboard/range-context.svelte.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import type { Redemption } from '#lib/redemption.js';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import ScanQrCodeIcon from '@lucide/svelte/icons/scan-qr-code';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserIcon from '@lucide/svelte/icons/user';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const range = getResultsRange();

  // The restaurant's calendar, whatever zone the owner is reading from.
  let day = $derived(
    zonedDateFormat(data.stats.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  // Before the first signup there is nothing to chart: the page is about getting one.
  // The demo's figures are generated, so it never starts empty.
  let firstRun = $derived(data.stats.signups === 0 && !data.restaurant.demo);

  const USED: Record<Redemption, string> = {
    online: 'Guests who open their ordering link.',
    'in-store': 'Guests who show their gift in store.',
    both: 'Guests who use their gift, online or in store.'
  };

  let ahead = $derived([
    {
      icon: UserIcon,
      title: 'VIP signups',
      detail: 'Each guest who joins, and where they scanned.'
    },
    {
      icon: GiftIcon,
      title: 'Welcome gifts used',
      detail: USED[data.stats.redemption]
    },
    {
      icon: StarIcon,
      title: 'New Google reviews',
      detail: data.stats.hasPlaceId
        ? 'Counted daily from your Google listing.'
        : 'Once we connect your Google listing.'
    }
  ]);
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

{#snippet qr(size: string)}
  <!-- Dark on white whatever the theme: many scanners reject an inverted code. -->
  <div class={['shrink-0 rounded-xl bg-white p-2.5 [&_svg]:block [&_svg]:size-full', size]}>
    {@html data.qrSvg}
  </div>
{/snippet}

<div class="mx-auto w-full max-w-6xl px-4 pb-14 sm:px-6 sm:pb-20">
  <!-- The band says "paused"; this says what it means for the numbers. -->
  {#if data.restaurant.paused}
    <Alert.Root role="status" class="mt-7">
      <CirclePauseIcon />
      <Alert.Title>Automated messages are paused</Alert.Title>
      <Alert.Description>
        Nothing is going out: no welcome offers, no reminders, no birthday treats. Your signup page
        is still live and still collecting VIPs, so signups below keep climbing. Offers already sent
        still work, so the other figures slow down rather than stop.
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if firstRun}
    <!-- The one job before the first guest: get the code onto the tables. -->
    <section
      aria-labelledby="first-vip"
      class="mt-7 grid grid-cols-1 gap-6 rounded-4xl bg-foreground px-5 py-7 text-background sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-10 sm:px-8 sm:py-8"
    >
      <div class="flex flex-col items-start gap-4">
        <span
          class="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground"
          aria-hidden="true"
        >
          <ScanQrCodeIcon class="size-6" />
        </span>
        <h2 id="first-vip" class="font-display text-4xl text-balance sm:text-5xl">
          Get your first VIP
        </h2>
        <p class="max-w-[46ch] leading-relaxed text-pretty text-background/80">
          Put your signup code where guests sit. The first scan starts your VIP club, and this page
          fills in from there.
        </p>

        <div class="flex flex-col items-start gap-3 self-stretch pt-1 sm:self-start">
          <Button
            href="/dashboard/{data.restaurant.slug}/qr"
            download
            variant="cta"
            size="cta"
            class="max-sm:w-full"
          >
            <DownloadIcon data-icon="inline-start" />
            Download the code
          </Button>
          {#if data.card.ready}
            <a
              href="/dashboard/{data.restaurant.slug}/qr/pdf"
              download
              class="text-sm font-bold underline decoration-2 underline-offset-4 hover:decoration-primary"
            >
              Download your table card (PDF, 5.5&nbsp;×&nbsp;8.5&nbsp;in)
            </a>
          {:else}
            <p class="max-w-[46ch] text-sm leading-relaxed text-pretty text-background/80">
              Your table card isn’t ready yet. The code works on anything you print in the meantime.
              <a
                href="/contact"
                class="font-bold text-background underline decoration-2 underline-offset-4 hover:decoration-primary"
              >
                Ask us
              </a>
            </p>
          {/if}
        </div>
      </div>

      {@render qr('size-44 sm:size-52 max-sm:self-start')}
    </section>

    <Card.Root class="mt-4 gap-3">
      <Card.Header>
        <Card.Title>What will appear here</Card.Title>
        <Card.Description class="text-pretty">
          From the first signup, this page shows:
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <ul class="grid gap-x-6 gap-y-4 md:grid-cols-3">
          {#each ahead as item (item.title)}
            <li class="flex items-start gap-3.5">
              <span
                class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
                aria-hidden="true"
              >
                <item.icon class="size-5" />
              </span>
              <span class="min-w-0 pt-0.5">
                <span class="block font-medium">{item.title}</span>
                <span class="block text-caption leading-snug text-pretty text-muted-foreground">
                  {item.detail}
                </span>
              </span>
            </li>
          {/each}
        </ul>
      </Card.Content>
    </Card.Root>
  {:else}
    <Results stats={data.stats} activity={data.activity} bind:range={range.key} rangeInBand />

    <!-- The printed things, in one place. Download only: an admin uploads the card,
         designed outside the app. -->
    <Card.Root class="mt-4 gap-0">
      <Card.Content
        class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-7"
      >
        {@render qr('self-start')}

        <div class="flex min-w-0 flex-col gap-4">
          <Card.Title>Print</Card.Title>

          <ul class="flex flex-col divide-y divide-muted border-y border-muted">
            <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div class="min-w-0">
                <p class="font-medium">Signup code</p>
                <p
                  class="truncate font-mono text-caption text-muted-foreground"
                  title={data.signupUrl}
                >
                  {data.signupUrl}
                </p>
              </div>
              <Button
                href="/dashboard/{data.restaurant.slug}/qr"
                download
                variant="cta-outline"
                size="cta-sm"
              >
                <DownloadIcon data-icon="inline-start" />
                Download PNG
              </Button>
            </li>
            <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div class="min-w-0">
                <p class="font-medium">Table card</p>
                <p class="text-caption text-muted-foreground tabular-nums">
                  5.5&nbsp;×&nbsp;8.5&nbsp;in{#if data.card.ready && data.card.madeAt}&nbsp;· made {day.format(
                      new Date(data.card.madeAt)
                    )}{/if}
                </p>
              </div>
              {#if data.card.ready}
                <Button
                  href="/dashboard/{data.restaurant.slug}/qr/pdf"
                  download
                  variant="cta-outline"
                  size="cta-sm"
                >
                  <DownloadIcon data-icon="inline-start" />
                  Download PDF
                </Button>
              {:else}
                <p class="text-sm font-medium text-muted-foreground">Not ready yet</p>
              {/if}
            </li>
          </ul>

          <p class="text-caption leading-relaxed text-pretty text-muted-foreground">
            The code never changes, so anything printed keeps working. For a vector file or a new
            card, <a
              href="/contact"
              class="font-medium text-foreground underline underline-offset-4 hover:decoration-2"
            >
              ask us
            </a>.
          </p>
        </div>
      </Card.Content>
    </Card.Root>
  {/if}
</div>
