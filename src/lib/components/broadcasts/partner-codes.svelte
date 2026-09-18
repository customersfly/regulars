<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import { OUTLINE_BTN, SECTION_TEXT, SECTION_TITLE } from './lamp';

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
    <h2 class={SECTION_TITLE}>Partner codes</h2>
    <p class="mt-2 {SECTION_TEXT}">
      Codes in the windows of local businesses. Each one is credited with the guests who scan it.
    </p>
  </div>

  <ul class="flex flex-col rounded-3xl bg-card p-6 shadow-hard">
    {#each partners as partner (partner.key)}
      <li
        class="flex flex-wrap items-center gap-x-3.5 gap-y-3 border-t border-muted py-3.5 first:border-t-0"
      >
        <QrCodeIcon class="size-5.5 shrink-0 text-foreground" aria-hidden="true" />
        <div class="min-w-40 flex-1">
          <p class="text-[15px] font-bold">{partner.name}</p>
          <p class="mt-0.5 text-[13px] leading-snug text-muted-foreground tabular-nums">
            {num.format(partner.signups)}
            {partner.signups === 1 ? 'signup' : 'signups'} · {num.format(partner.used)} used their gift
            {#if partner.signups > 0}
              ({pct.format(partner.used / partner.signups)})
            {/if}
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            href="/dashboard/{slug}/qr/partners/{partner.key}"
            download
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BTN}
          >
            QR code
          </Button>
          {#if partner.pdfReady}
            <Button
              href="/dashboard/{slug}/qr/partners/{partner.key}/pdf"
              download
              variant="outline"
              size="cta-sm"
              class={OUTLINE_BTN}
            >
              Window card
            </Button>
          {:else}
            <span class="text-[13px] text-muted-foreground">
              No card made yet. Ask CustomersFly.
            </span>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</section>
