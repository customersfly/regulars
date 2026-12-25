<script lang="ts">
  import { countOf } from '#lib/format.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';

  /**
   * The owner's read-only view of live partner codes: keys are printed and the codes are the
   * operator's to add or retire. Guests who join through one are the partner's, so they are
   * not sent a referral invite.
   */
  let {
    partners,
    slug,
  }: {
    partners: { key: string; name: string; signups: number; cardReady: boolean }[];
    slug: string;
  } = $props();
</script>

<Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
  <Card.Header>
    <Card.Title level={3}>Partner codes</Card.Title>
    <Card.Description class="max-w-[62ch] text-caption leading-snug text-pretty">
      Codes in the windows of local businesses. A guest who joins through one is credited to that
      partner, so they are never invited to refer a friend: the partner sent them, not a friend.
      Your operator adds and retires codes.
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <ul class="flex flex-col divide-y divide-muted">
      {#each partners as partner (partner.key)}
        <li class="flex flex-wrap items-center gap-x-3.5 gap-y-3 py-3.5">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background"
            aria-hidden="true"
          >
            <QrCodeIcon class="size-5" />
          </span>
          <div class="min-w-40 flex-1">
            <h4 class="text-small font-bold">{partner.name}</h4>
            <p class="mt-0.5 text-caption text-muted-foreground tabular-nums">
              {countOf(partner.signups, 'signup')}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button
              href="/dashboard/{slug}/qr?partner={encodeURIComponent(partner.key)}"
              download
              variant="cta-outline"
              size="cta-sm"
              aria-label="QR code for {partner.name}"
            >
              QR code
            </Button>
            {#if partner.cardReady}
              <Button
                href="/dashboard/{slug}/qr/card?partner={encodeURIComponent(partner.key)}"
                download
                variant="cta-outline"
                size="cta-sm"
                aria-label="Window card for {partner.name}"
              >
                Window card
              </Button>
            {:else}
              <span class="text-caption text-muted-foreground">No window card yet</span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Card.Content>
</Card.Root>
