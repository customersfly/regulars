<script lang="ts">
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import StoreIcon from '@lucide/svelte/icons/store';
  import TicketIcon from '@lucide/svelte/icons/ticket';

  /**
   * The guest's side of the form being filled in, live: the signup page and the
   * welcome message. Pinned to the guest cream rather than themed, because that is
   * what a guest's phone shows whatever mode it is in.
   */
  let {
    name,
    slug,
    offerDescription,
    welcomePromoCode,
    redemption,
    orderingUrl,
    logoKey = null,
    logoFile = null
  }: {
    name: string;
    slug: string;
    /** The first welcome offer, the one this form edits. A welcome can offer several; this draws one. */
    offerDescription: string;
    welcomePromoCode: string;
    /** The form's raw select value; anything but the two in-store modes draws the online hop. */
    redemption: string;
    orderingUrl: string;
    logoKey?: string | null;
    /** A logo picked but not yet uploaded — it has no key to be fetched by. */
    logoFile?: File | null;
  } = $props();

  // Revoked when replaced or on teardown: an object URL pins the whole file in memory until it is.
  let logoSrc = $state<string | null>(null);
  $effect(() => {
    if (!logoFile) {
      logoSrc = null;
      return;
    }
    const url = URL.createObjectURL(logoFile);
    logoSrc = url;
    return () => URL.revokeObjectURL(url);
  });

  let displayName = $derived(name.trim() || 'Your restaurant');
  let displaySlug = $derived(slug.trim() || 'your-restaurant');
  let offer = $derived(offerDescription.trim());
  let promo = $derived(welcomePromoCode.trim().toUpperCase());
  let inStore = $derived(redemption === 'in-store' || redemption === 'both');
  let online = $derived(redemption !== 'in-store');

  // The host alone. An address that will not parse is shown as typed, not as "nowhere yet".
  let ordering = $derived.by(() => {
    const raw = orderingUrl.trim();
    if (!raw) return null;
    try {
      return new URL(raw).host;
    } catch {
      return raw;
    }
  });
</script>

<div class="flex flex-col gap-3">
  <p class="text-sm font-medium text-muted-foreground">What the guest gets</p>

  <div
    class="flex flex-col items-center gap-3 rounded-2xl border border-[#e5ded3] p-5 text-center"
    style="background-color: #fcf8f3; color: #3b2f28"
  >
    <BrandMark
      name={displayName}
      {logoKey}
      src={logoSrc}
      size="lg"
      class="ring-offset-2 ring-offset-[#fcf8f3]"
    />
    <p class="text-[0.65rem] font-semibold tracking-[0.2em] uppercase" style="color: #9a7b44">
      VIP Club
    </p>
    <p class="font-display text-xl leading-tight font-semibold text-balance">
      {displayName}
    </p>
    <p class="text-xs leading-relaxed" style="color: #6c5b50">
      Join the VIP club and get
      {#if offer}
        <span class="font-semibold" style="color: #3b2f28">{offer.toLowerCase()}</span>
      {:else}
        <span class="rounded bg-[#e9e0d4] px-6 py-0.5 align-middle text-transparent">offer</span>
      {/if}, plus the occasional treat, only for VIPs.
    </p>
    <span
      class="rounded-full px-4 py-1.5 text-xs font-semibold"
      style="background-color: #f0b53f; color: #4a3410"
    >
      Get my welcome gift
    </span>
    <p class="font-mono text-[0.65rem] break-all" style="color: #9a8577">
      customersfly.com/{displaySlug}/vip
    </p>
  </div>

  <div class="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
    <p class="flex items-center gap-2 text-xs font-medium">
      <TicketIcon class="size-3.5 shrink-0 text-primary-ink" />
      Their welcome offer
    </p>
    <!-- One row per door the link has. -->
    {#if online}
      <div class="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted-foreground">
        <span class="rounded-md bg-muted px-2 py-1 font-mono">/go/&hellip;</span>
        <ArrowUpRightIcon class="size-3 shrink-0" />
        {#if ordering}
          <span class="rounded-md bg-primary/15 px-2 py-1 font-mono break-all text-primary-ink">
            {ordering}
          </span>
        {:else}
          <span class="rounded-md bg-destructive/10 px-2 py-1 text-destructive">nowhere yet</span>
        {/if}
      </div>
    {/if}
    {#if inStore}
      <div class="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted-foreground">
        <span class="rounded-md bg-muted px-2 py-1 font-mono">/go/&hellip;</span>
        <StoreIcon class="size-3 shrink-0" />
        <span class="rounded-md bg-primary/15 px-2 py-1 text-primary-ink">
          Redeem in store, in front of staff
        </span>
      </div>
    {/if}
    <p class="text-[0.7rem] leading-relaxed text-muted-foreground">
      {#if promo}
        Sent with the code <span class="font-mono font-semibold text-foreground">{promo}</span>
        {online && inStore
          ? 'to enter at checkout or read out at the counter.'
          : online
            ? 'to enter at checkout.'
            : 'for staff to key into the till.'}
      {:else}
        Sent as the link alone, with no code.
      {/if}
    </p>
  </div>
</div>
