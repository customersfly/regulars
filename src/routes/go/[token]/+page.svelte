<script lang="ts">
  import { REDEEM_WINDOW_MS, isLive, type LiveAnchor } from '$lib/redeem-window';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import GiftTicket from '$lib/components/guest/gift-ticket.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  /**
   * The hosted offer page — what a guest's tracked link opens when their
   * restaurant has an in-store door, or when they still have a gift to pick
   * (decisions.md §50, §52). An online-only restaurant's link with one answer
   * never renders this; its load redirects.
   *
   * While there is a choice, a ticket per gift under a masthead that says the
   * first button tapped is the pick. Once there is one — or when there was only
   * ever one gift — a single ticket, exactly the page `gift-ticket.svelte` was
   * extracted from.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let gifts = $derived(data.items);
  let choosing = $derived(gifts.length > 1);

  /**
   * The redemption mapped onto this device's clock (see redeem-window.ts for
   * why an age and not an instant), and the gift it belongs to.
   *
   * One, because only the pick can be redeemed. Kept with its gift id for the
   * moment between a redeem landing and the re-fetch that removes the other
   * tickets: during that moment all of them are still drawn, and only the one
   * that was tapped may show the staff screen. Never cleared once set — it is
   * what keeps the ticket saying "redeemed" even if the re-fetch failed; only
   * the live *screen* expires, via `isLive`.
   */
  let live = $state<{ id: string; anchor: LiveAnchor } | null>(null);

  // A recent redemption enters the live state from the load too — that is what
  // lets the countdown survive a reload at the counter. An old one never does:
  // the age is already past the window.
  $effect(() => {
    if (
      live === null &&
      gifts.length === 1 &&
      data.redeemedAgoMs !== null &&
      data.redeemedAgoMs < REDEEM_WINDOW_MS
    ) {
      live = { id: gifts[0].id, anchor: { clientMs: Date.now(), ageMs: data.redeemedAgoMs } };
    }
  });

  /**
   * Ticks every second while the screen is live, so staff see a number that is
   * visibly alive rather than a screenshot. When the window closes `isLive`
   * flips false, the effect re-runs, and its cleanup stops the interval.
   */
  let now = $state(Date.now());
  let anyLive = $derived(isLive(live?.anchor ?? null, now));
  $effect(() => {
    if (!anyLive) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let redeemed = $derived(data.redeemedAt !== null || live !== null);

  /**
   * The failure, and which gift it was about. A refusal is raised on its own
   * ticket; a lost pick is also raised above the page, because the ticket it
   * was about stops being drawn as soon as the page learns of the pick.
   */
  let failMessage = $derived(form && 'message' in form ? form.message : null);
  let failedGift = $derived(form && 'item' in form ? form.item : null);
  let pickRefused = $derived(Boolean(form && 'refused' in form && form.refused === 'chosen'));

  /** A single gift picked from several says so; one that was always alone does not. */
  let picked = $derived(!choosing && data.optionCount > 1);

  let title = $derived(choosing ? 'Pick your gift' : 'Your gift');
  let heading = $derived(
    anyLive ? 'Show this to staff' : redeemed ? 'Your gift, enjoyed' : picked ? 'Your pick' : title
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

  {#if pickRefused && failMessage}
    <Alert.Root variant="destructive" class="mb-6">
      <CircleAlertIcon />
      <Alert.Description>{failMessage}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if choosing}
    <!-- The masthead a choice needs: with a ticket per gift, the mark and the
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
        {gifts.length} gifts to choose from, and one is yours. The first button you tap is your pick.
      </p>
    </header>
  {/if}

  <div class="flex flex-col gap-6">
    {#each gifts as gift, index (gift.id)}
      <GiftTicket
        gift={{ ...gift, redeemedAt: choosing ? null : data.redeemedAt }}
        canRedeemInStore={data.canRedeemInStore}
        timezone={data.timezone}
        anchor={live?.id === gift.id ? live.anchor : null}
        {now}
        failMessage={failedGift === gift.id ? failMessage : null}
        eyebrow={choosing ? `Gift ${index + 1} of ${gifts.length}` : data.restaurantName}
        heading={choosing ? null : heading}
        onRedeemed={(id, ageMs) => (live = { id, anchor: { clientMs: Date.now(), ageMs } })}
      >
        {#snippet masthead()}
          {#if !choosing}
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
          {#if data.isDemo && redeemed && !choosing}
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
