<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import SignpostIcon from '@lucide/svelte/icons/signpost';

  // The owner's read-only view of live partner codes: the key is printed and the cards are
  // made by us, so there is nothing here to change. Retired codes are the admin's.
  interface PartnerCode {
    key: string;
    name: string;
    signups: number;
    used: number;
    pdfReady: boolean;
  }

  let { partners, slug }: { partners: PartnerCode[]; slug: string } = $props();

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class="font-display text-2xl font-semibold tracking-tight">Partner codes</h2>
    <p class="mt-1 max-w-prose text-sm text-muted-foreground">
      Codes in the windows of local businesses. Guests who scan one join your list with the same
      welcome offers, and are counted here against the partner that brought them.
    </p>
  </div>

  <ul class="grid gap-3 sm:grid-cols-2">
    {#each partners as partner (partner.key)}
      <li class="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div class="flex items-center gap-2">
          <SignpostIcon class="size-4 text-muted-foreground" />
          <h3 class="font-display text-lg font-semibold tracking-tight">{partner.name}</h3>
        </div>
        <p class="text-sm tabular-nums">
          <span class="font-medium">{num.format(partner.signups)}</span>
          {partner.signups === 1 ? 'signup' : 'signups'} ·
          <span class="font-medium">{num.format(partner.used)}</span> used their gift
          {#if partner.signups > 0}
            <span class="text-muted-foreground">({pct.format(partner.used / partner.signups)})</span
            >
          {/if}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            href="/dashboard/{slug}/qr/partners/{partner.key}"
            download
            variant="outline"
            size="sm"
            class="rounded-full"
          >
            <DownloadIcon />
            QR code
          </Button>
          {#if partner.pdfReady}
            <Button
              href="/dashboard/{slug}/qr/partners/{partner.key}/pdf"
              download
              variant="outline"
              size="sm"
              class="rounded-full"
            >
              <DownloadIcon />
              Window card
            </Button>
          {:else}
            <span class="text-xs text-muted-foreground"> No card made yet. Ask CustomersFly. </span>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</section>
