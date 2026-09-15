<script lang="ts">
  import { tick } from 'svelte';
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
   * While there is a choice, the page separates choosing a gift from using it:
   * every ticket offers "Choose this gift", and choosing one opens its doors
   * and folds the others into a row each. Choosing is page state and writes
   * nothing — the pick is still the first door tapped (§52). Once there is a
   * pick, or when there was only ever one gift, a single ticket, exactly the
   * page `gift-ticket.svelte` was extracted from.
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

  /**
   * The gift the guest has chosen to use, while there is a choice. Client-only
   * and never sent: a door on the chosen ticket is what writes the pick. Read
   * through `gifts`, so an id the re-fetch no longer draws selects nothing.
   */
  let selectedId = $state<string | null>(null);
  let selected = $derived(choosing ? (gifts.find((g) => g.id === selectedId) ?? null) : null);

  // A refusal names its gift, and its message is drawn on that gift's doors —
  // which only a selected ticket shows. So a refusal selects the gift it was
  // about, or the message would sit on a ticket folded into a row.
  $effect(() => {
    if (failedGift && choosing) selectedId = failedGift;
  });

  // A redemption in flight belongs to the ticket that was tapped; the rows stop
  // offering another gift until the re-fetch draws the pick alone.
  let locked = $derived(live !== null);

  /**
   * Moves the selection, and focus with it: the button pressed is replaced by
   * doors (or folded into a row), so focus would otherwise fall to the body.
   */
  async function choose(id: string | null) {
    selectedId = id;
    await tick();
    document.getElementById(id ? `gift-${id}` : 'gift-choice')?.focus();
  }

  /** Which doors the set has, for the one sentence that explains the choice. */
  let doors = $derived.by(() => {
    const online = gifts.some((g) => g.canOrderOnline);
    if (online && data.canRedeemInStore) return 'online or in store';
    return online ? 'online' : 'in store';
  });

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

<GuestPage accent={data.accent}>
  {#snippet stepper()}
    {#if data.isDemo}
      <DemoStepper step={3} done={2} tone="paper" />
    {/if}
  {/snippet}

  {#if data.isDemo}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is the page your guest's link opens, from the text, the email, or the signup screen.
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
         happens to be first. Focus returns here when a selection is undone. -->
    <header id="gift-choice" tabindex="-1" class="mb-7 text-center outline-none">
      <BrandMark
        name={data.restaurantName}
        logoKey={data.logoKey}
        size="xl"
        class="mx-auto mb-5"
      />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">{heading}</h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
      <p class="text-sm text-muted-foreground">
        {gifts.length} gifts to choose from. Pick one, then use it {doors}.
      </p>
    </header>
  {/if}

  <div class="flex flex-col gap-6">
    {#each gifts as gift, index (gift.id)}
      {#if selected && selected.id !== gift.id}
        <!-- Another gift is chosen, so this one folds to a row: still there to
             switch to, no longer a stack of equal buttons competing with the
             doors that matter. -->
        <!-- Wraps rather than squeezes: on a phone the description takes the
             line and the switch drops under it, instead of a three-word column
             of italics beside the button. -->
        <div
          class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-foreground/10 bg-card px-5 py-3 text-left"
        >
          <span class="font-display text-sm text-muted-foreground" aria-hidden="true"
            >No. {index + 1}</span
          >
          <p
            class="min-w-0 flex-1 basis-48 font-display text-lg leading-snug text-primary-ink italic"
          >
            {gift.description}
          </p>
          {#if !locked}
            <button
              type="button"
              class="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-primary-ink underline underline-offset-4"
              onclick={() => choose(gift.id)}
            >
              Choose this instead<span class="sr-only">: {gift.description}</span>
            </button>
          {/if}
        </div>
      {:else}
        <GiftTicket
          gift={{ ...gift, redeemedAt: choosing ? null : data.redeemedAt }}
          canRedeemInStore={data.canRedeemInStore}
          timezone={data.timezone}
          anchor={live?.id === gift.id ? live.anchor : null}
          {now}
          failMessage={failedGift === gift.id ? failMessage : null}
          letterhead={choosing ? null : data.restaurantName}
          number={choosing ? index + 1 : null}
          setSize={choosing ? gifts.length : null}
          choice={choosing ? (selected ? 'selected' : 'open') : null}
          onChoose={() => choose(gift.id)}
          onChange={() => choose(null)}
          heading={choosing ? null : heading}
          onRedeemed={(id, ageMs) => (live = { id, anchor: { clientMs: Date.now(), ageMs } })}
        >
          {#snippet masthead()}
            {#if !choosing}
              <BrandMark
                name={data.restaurantName}
                logoKey={data.logoKey}
                size="xl"
                class="mx-auto mb-5"
              />
            {/if}
          {/snippet}

          {#snippet footer()}
            <!-- The demo's last guest beat hands the reader on to the owner's
                 side. Only once the gift is spent: before that the walkthrough
                 is still about the guest. -->
            {#if data.isDemo && redeemed && !choosing}
              <MenuRule class="w-full" glyph="◆" />
              <Button href="/demo/dashboard" size="guest" variant="outline" class="px-7">
                See the owner dashboard
                <ArrowRightIcon />
              </Button>
            {/if}
          {/snippet}
        </GiftTicket>
      {/if}
    {/each}
  </div>
</GuestPage>
