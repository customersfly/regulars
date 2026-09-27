<script lang="ts">
  import { countOf, formatCount, formatPercent } from '$lib/format';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';

  // The owner's read-only view of live partner codes: the key is printed and the
  // cards are made by us. Retired codes are the admin's.
  interface PartnerCode {
    key: string;
    name: string;
    signups: number;
    used: number;
    pdfReady: boolean;
  }

  let { partners, slug }: { partners: PartnerCode[]; slug: string } = $props();
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class="font-display text-3xl">Partner codes</h2>
    <p class="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">
      Codes in the windows of local businesses. Each one is credited with the guests who scan it.
    </p>
  </div>

  <Card.Root class="gap-0 p-6">
    <ul class="flex flex-col divide-y divide-muted">
      {#each partners as partner (partner.key)}
        <li class="flex flex-wrap items-center gap-x-3.5 gap-y-3 py-3.5">
          <QrCodeIcon class="size-5.5 shrink-0 text-foreground" aria-hidden="true" />
          <div class="min-w-40 flex-1">
            <p class="text-[15px] font-bold">{partner.name}</p>
            <p class="mt-0.5 text-[13px] leading-snug text-muted-foreground tabular-nums">
              {countOf(partner.signups, 'signup')} · {formatCount(partner.used)} used their gift
              {#if partner.signups > 0}
                ({formatPercent(partner.used / partner.signups)})
              {/if}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button
              href="/dashboard/{slug}/qr/partners/{partner.key}"
              download
              variant="cta-outline"
              size="cta-sm"
              aria-label="QR code for {partner.name}"
            >
              QR code
            </Button>
            {#if partner.pdfReady}
              <Button
                href="/dashboard/{slug}/qr/partners/{partner.key}/pdf"
                download
                variant="cta-outline"
                size="cta-sm"
                aria-label="Window card for {partner.name}"
              >
                Window card
              </Button>
            {:else}
              <span class="text-[13px] text-muted-foreground"
                >No card made yet. Ask CustomersFly.</span
              >
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>
</section>
