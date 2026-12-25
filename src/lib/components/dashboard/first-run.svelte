<script lang="ts">
  import type { Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import ScanQrCodeIcon from '@lucide/svelte/icons/scan-qr-code';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserIcon from '@lucide/svelte/icons/user';

  /**
   * Results before the first signup: the one job is getting the code onto the tables, then
   * what this page will show once guests arrive. No tiles, no charts, no range.
   */
  let {
    slug,
    qrSvg,
    cardReady,
    redemption,
    hasPlaceId,
  }: {
    slug: string;
    /** Server-rendered by `qrSvg`, dark on white. */
    qrSvg: string;
    cardReady: boolean;
    redemption: Redemption;
    hasPlaceId: boolean;
  } = $props();

  const USED: Record<Redemption, string> = {
    online: 'Guests who open their ordering link.',
    'in-store': 'Guests who show their gift in store.',
    both: 'Guests who use their gift, online or in store.',
  };

  let ahead = $derived([
    {
      icon: UserIcon,
      title: 'VIP signups',
      detail: 'Each guest who joins, and where they scanned.',
    },
    { icon: GiftIcon, title: 'Welcome gifts used', detail: USED[redemption] },
    {
      icon: StarIcon,
      title: 'New Google reviews',
      detail: hasPlaceId
        ? 'Counted daily from your Google listing.'
        : 'Once your Google listing is connected.',
    },
  ]);
</script>

<section
  aria-labelledby="first-vip"
  class="grid grid-cols-1 gap-6 rounded-4xl bg-foreground px-5 py-7 text-background sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-10 sm:px-8 sm:py-8"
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
      <Button href="/dashboard/{slug}/qr" download variant="cta" size="cta" class="max-sm:w-full">
        <DownloadIcon data-icon="inline-start" />
        Download the code
      </Button>
      {#if cardReady}
        <a
          href="/dashboard/{slug}/qr/card"
          download
          class="text-sm font-bold underline decoration-2 underline-offset-4 hover:decoration-primary"
        >
          Download your table card (PDF, 5.5&nbsp;×&nbsp;8.5&nbsp;in)
        </a>
      {:else}
        <p class="max-w-[46ch] text-sm leading-relaxed text-pretty text-background/80">
          Your table card isn’t ready yet. The code works on anything you print in the meantime.
        </p>
      {/if}
    </div>
  </div>
  <!-- Dark on white whatever the theme: many scanners reject an inverted code. -->
  <div
    class="size-44 shrink-0 rounded-xl bg-white p-2.5 max-sm:self-start sm:size-52 [&_svg]:block [&_svg]:size-full"
  >
    {@html qrSvg}
  </div>
</section>

<Card.Root class="mt-4 gap-3">
  <Card.Header>
    <Card.Title>What will appear here</Card.Title>
    <Card.Description class="text-pretty">From the first signup, this page shows:</Card.Description>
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
