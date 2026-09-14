<script lang="ts">
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import StoreIcon from '@lucide/svelte/icons/store';
  import TicketIcon from '@lucide/svelte/icons/ticket';

  /**
   * The guest's side of the form being filled in, live.
   *
   * Provisioning is eleven fields whose whole effect is on two screens the
   * admin filling them in never sees: the signup page a table card leads to,
   * and the welcome message that follows. This is those two, drawn from the
   * values as they are typed — the same `BrandMark` a guest gets, the offer
   * sentence in the wording the signup page actually uses, and the hop a
   * tracked link makes.
   *
   * Pinned to the guest palette rather than themed, for the same reason the
   * owner settings page pins its email preview: a guest scanning a table card
   * gets the printed-menu cream whatever mode their phone is in, so a preview
   * that went dark with the console would be showing something nobody sees.
   * The `BrandMark` monogram inside is drawn in the app's own tokens, so treat
   * the letter as the promise there and not the exact tint.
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
    /**
     * The **first** welcome offer, which is the one this form edits.
     *
     * A welcome can offer a guest a choice of several (decisions.md §52), and this preview
     * deliberately draws only this one: it renders the form's own live values,
     * and the form has one box. The signup page a guest actually opens names
     * every active offer — the field's own description says so, and the
     * owner's Campaigns page is where the rest are seen.
     */
    offerDescription: string;
    welcomePromoCode: string;
    /** The form's raw select value; anything but the two in-store modes draws the online hop. */
    redemption: string;
    orderingUrl: string;
    logoKey?: string | null;
    /** A logo picked but not yet uploaded — it has no key to be fetched by. */
    logoFile?: File | null;
  } = $props();

  // Revoked as soon as it is replaced or the panel goes away: an object URL
  // pins the whole file in memory until it is, and an admin trying four logos
  // would otherwise leave all four there.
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

  // The host alone, because that is the part of an ordering link the admin is
  // checking — that it points at the ordering page and not the homepage. An
  // address that will not parse is shown as typed rather than reduced to
  // "nowhere yet": half a URL is a mistake to correct, and an empty box is a
  // field that has not been filled in, and they are not the same problem.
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
  <p class="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
    What the guest gets
  </p>

  <!-- The signup page, at a glance. Cream, ruled and centred, because that is
       what a phone shows after the table card is scanned. -->
  <div
    class="flex flex-col items-center gap-3 rounded-2xl border border-[#e5ded3] p-5 text-center"
    style="background-color: #fcf8f3; color: #3b2f28"
  >
    <BrandMark
      name={displayName}
      {logoKey}
      src={logoSrc}
      class="size-14 text-xl ring-offset-2 ring-offset-[#fcf8f3]"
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
      {/if}
      — plus the occasional treat, only for VIPs.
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

  <!-- And the message that follows it — the only place the promo code and the
       ordering site are seen together, which is how an admin catches a code
       typed for a checkout that has no field for it. -->
  <div class="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
    <p class="flex items-center gap-2 text-xs font-medium">
      <TicketIcon class="size-3.5 shrink-0 text-primary-ink" />
      Their welcome offer
    </p>
    <!-- One row per door the link has. The online hop names the host; the
         in-store one names the screen, since there is no address to check. -->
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
        Sent as the link alone — no code.
      {/if}
    </p>
  </div>
</div>
