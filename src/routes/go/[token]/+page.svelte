<script lang="ts">
  import { REDEEM_WINDOW_MS, isLive, type LiveAnchor } from '$lib/redeem-window';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import GiftTicket from '$lib/components/guest/gift-ticket.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { ActionData, PageData } from './$types';

  /**
   * The hosted offer page — what a guest's tracked link opens when their
   * restaurant has an in-store door, or when they are holding more than one
   * gift (decisions.md §50, §52). An online-only restaurant's link to a single
   * gift never renders this; its load redirects.
   *
   * One ticket per gift, drawn by `gift-ticket.svelte`. A guest holding one
   * sees exactly the page that component was extracted from — the mark and the
   * restaurant's name inside the ticket's own header. A set puts them in a
   * masthead above the stack, and each ticket carries "Gift 2 of 3" instead.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let gifts = $derived(data.items);
  let several = $derived(gifts.length > 1);

  /**
   * Each gift's redemption instant, mapped onto this device's clock (see
   * redeem-window.ts for why an age and not an instant), keyed by gift id.
   *
   * The page owns them rather than each ticket, because one interval below has
   * to see them all. Never cleared once set: an anchor is what keeps a ticket
   * saying "redeemed" even if the post-action re-fetch failed — only the live
   * *screen* expires, via `isLive`.
   */
  let anchors = $state<Record<string, LiveAnchor>>({});

  // A recently-redeemed gift enters the live state from the load too — that is
  // what lets the countdown survive a reload at the counter. An old redemption
  // never does: the age is already past the window.
  $effect(() => {
    for (const gift of data.items) {
      if (
        anchors[gift.id] === undefined &&
        gift.redeemedAgoMs !== null &&
        gift.redeemedAgoMs < REDEEM_WINDOW_MS
      ) {
        anchors[gift.id] = { clientMs: Date.now(), ageMs: gift.redeemedAgoMs };
      }
    }
  });

  /**
   * One ticker for the whole page, running only while some ticket is live.
   *
   * Ticks every second so staff see a number that is visibly alive rather than
   * a screenshot. When the last window closes `anyLive` flips false, the effect
   * re-runs, and its cleanup stops the interval — the screens settle and
   * nothing keeps ticking.
   */
  let now = $state(Date.now());
  let anyLive = $derived(gifts.some((gift) => isLive(anchors[gift.id] ?? null, now)));
  $effect(() => {
    if (!anyLive) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let allRedeemed = $derived(
    gifts.every((gift) => gift.redeemedAt !== null || anchors[gift.id] !== undefined)
  );

  /**
   * The failure, and which gift it was about.
   *
   * Every refusal the action returns names its gift, so the message is raised
   * on that ticket rather than over all of them — a 409 on the second gift must
   * not put "already been redeemed" under the first.
   */
  let failMessage = $derived(form && 'message' in form ? form.message : null);
  let failedGift = $derived(form && 'item' in form ? form.item : null);

  let title = $derived(several ? 'Your gifts' : 'Your gift');
  let heading = $derived(
    anyLive
      ? several
        ? 'Show the ticket below to staff'
        : 'Show this to staff'
      : allRedeemed
        ? several
          ? 'Your gifts, enjoyed'
          : 'Your gift, enjoyed'
        : title
  );
</script>

<Seo
  title="{title} from {data.restaurantName}"
  description="{title} from {data.restaurantName}."
  noindex
/>

<GuestPage>
  {#snippet stepper()}
    {#if data.isDemo}
      <DemoStepper step={3} done={2} tone="paper" />
    {/if}
  {/snippet}

  {#if data.isDemo}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is the page your guest's link opens — from the text, the email, or the signup screen.
    </p>
  {/if}

  {#if several}
    <!-- The masthead a set needs: with a ticket per gift, the mark and the
         restaurant's name belong to the stack rather than to whichever gift
         happens to be first. -->
    <header class="mb-7 text-center">
      <BrandMark name={data.restaurantName} logoKey={data.logoKey} class="mx-auto mb-5 size-16" />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">{heading}</h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
      <p class="text-sm text-muted-foreground">
        {gifts.length} gifts to use on your next order — each one once.
      </p>
    </header>
  {/if}

  <div class="flex flex-col gap-6">
    {#each gifts as gift, index (gift.id)}
      <GiftTicket
        {gift}
        canRedeemInStore={data.canRedeemInStore}
        timezone={data.timezone}
        anchor={anchors[gift.id] ?? null}
        {now}
        failMessage={failedGift === gift.id ? failMessage : null}
        eyebrow={several ? `Gift ${index + 1} of ${gifts.length}` : data.restaurantName}
        heading={several ? null : heading}
        onRedeemed={(id, ageMs) => (anchors[id] = { clientMs: Date.now(), ageMs })}
      >
        {#snippet masthead()}
          {#if !several}
            <BrandMark
              name={data.restaurantName}
              logoKey={data.logoKey}
              class="mx-auto mb-5 size-16"
            />
          {/if}
        {/snippet}

        {#snippet footer()}
          <!-- The demo's last guest beat hands the reader on to the owner's
               side. Only once the gift is spent: before that the walkthrough
               is still about the guest. -->
          {#if data.isDemo && allRedeemed && index === gifts.length - 1}
            <MenuRule class="w-full" glyph="◆" />
            <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full px-7">
              See the owner dashboard
              <ArrowRightIcon />
            </Button>
          {/if}
        {/snippet}
      </GiftTicket>
    {/each}
  </div>
</GuestPage>
