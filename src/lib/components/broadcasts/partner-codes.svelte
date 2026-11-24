<script lang="ts">
  import { countOf, formatCount, formatPercent } from '#lib/format.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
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
    <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-muted-foreground">
      Codes in the windows of local businesses. Each one is credited with the guests who scan it.
    </p>
  </div>

  <Card.Root class="gap-0 p-6">
    <ul class="flex flex-col divide-y divide-muted">
      {#each partners as partner (partner.key)}
        <li class="flex flex-wrap items-center gap-x-3.5 gap-y-3 py-3.5">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background text-foreground"
            aria-hidden="true"
          >
            <QrCodeIcon class="size-5" />
          </span>
          <div class="min-w-40 flex-1">
            <h3 class="text-small font-bold">{partner.name}</h3>
            <p class="mt-0.5 text-caption leading-snug text-muted-foreground tabular-nums">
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
              <span class="text-caption text-muted-foreground">
                No window card yet.
                <a
                  href="/contact"
                  class="font-medium text-foreground underline underline-offset-4 hover:decoration-2"
                >
                  Ask us
                </a>
              </span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>
</section>
