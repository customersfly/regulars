<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import {
    REDEEM_WINDOW_MS,
    countdown,
    isLive,
    remainingMs,
    type LiveAnchor
  } from '$lib/redeem-window';
  import { zonedDateFormat } from '$lib/wall-clock';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import StoreIcon from '@lucide/svelte/icons/store';
  import type { ActionData, PageData } from './$types';

  /**
   * The hosted offer page — what a guest's tracked link opens when their
   * restaurant has an in-store door (decisions.md §50). An online-only
   * restaurant's link never renders this; its load redirects.
   *
   * The offer is a ticket: the gift above a perforated tear line, the doors on
   * the stub below it. After "Redeem in store" the stub becomes the screen
   * for staff — one large countdown, the gift, nothing else — and after the
   * window closes it settles to a stamped, spent stub.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The ticket's letterspaced take on the shared Badge, not a second pill.
  const stampBadge = 'h-auto rounded-full px-3 py-1 font-semibold tracking-[0.18em] uppercase';

  let confirmOpen = $state(false);
  let submitting = $state(false);

  let failMessage = $derived(form && 'message' in form ? form.message : null);

  // The redemption instant mapped onto this device's clock (see
  // redeem-window.ts for why an age and not an instant). Never cleared once
  // set: the anchor is what keeps the page saying "redeemed" even if the
  // post-action re-fetch failed — only the live *screen* expires, via
  // `isLive` below.
  let liveAnchor = $state<LiveAnchor | null>(null);

  // A recently-redeemed offer enters the live state from the load too — that
  // is what lets the countdown survive a reload at the counter. An old
  // redemption never does: the age is already past the window.
  $effect(() => {
    if (
      liveAnchor === null &&
      data.redeemedAgoMs !== null &&
      data.redeemedAgoMs < REDEEM_WINDOW_MS
    ) {
      liveAnchor = { clientMs: Date.now(), ageMs: data.redeemedAgoMs };
    }
  });

  // The page follows this rather than `data.redeemedAt` directly: the
  // redemption is real the moment the action succeeds, and the page must say
  // so even if the post-action re-fetch is still in flight (or failed).
  let redeemed = $derived(liveAnchor !== null || data.redeemedAt !== null);

  // Ticks every second while the staff screen is up, so staff see a number
  // that is visibly alive rather than a screenshot. When the window closes,
  // `liveVisible` flips false, the effect re-runs, and its cleanup stops the
  // interval — the screen settles and nothing keeps ticking.
  let now = $state(Date.now());
  let liveVisible = $derived(isLive(liveAnchor, now));
  $effect(() => {
    if (!liveVisible) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let remaining = $derived(liveAnchor ? countdown(remainingMs(liveAnchor, now)) : '0:00');

  // Device-local on purpose: staff and guest are in the same room, and this
  // renders only after hydration. Derived from the anchor, not the server's
  // epoch ms, so it agrees with the clock on the phone staff are looking at.
  let confirmedTime = $derived(
    liveAnchor
      ? new Date(liveAnchor.clientMs - liveAnchor.ageMs).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit'
        })
      : null
  );

  // The settled badge's date, in the restaurant's zone like every stored
  // date the guest is shown. The stored instant when the re-fetch has landed;
  // the anchor's arithmetic while it has not.
  let day = $derived(
    zonedDateFormat(data.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
  let redeemedOn = $derived(
    data.redeemedAt
      ? day.format(new Date(data.redeemedAt))
      : liveAnchor
        ? day.format(new Date(liveAnchor.clientMs - liveAnchor.ageMs))
        : null
  );

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string; data?: Record<string, unknown> };
      update: () => Promise<void>;
    }) => {
      submitting = false;
      // The dialog no longer closes itself once its action submits a form, so
      // close it here on success. The anchor is set from the device clock at
      // the moment the response arrived — the staff screen must not wait on
      // the load re-fetch `update()` starts — and carries the server-computed
      // age, so latency shortens the window instead of quietly extending it.
      if (result.type === 'success') {
        confirmOpen = false;
        const age = result.data?.redeemedAgoMs;
        liveAnchor = { clientMs: Date.now(), ageMs: typeof age === 'number' ? age : 0 };
      }
      await update();
      // `update()` only re-fetches load data on success; after a refusal the
      // page must stop offering a door that is shut, so re-fetch here. A 409
      // means somebody redeemed it already and the fresh data settles the
      // page; on a 429 the offer is untouched and the dialog stays open
      // showing the message.
      if (result.type === 'failure') await invalidateAll();
    };
  }
</script>

<Seo
  title="Your {data.restaurantName} gift"
  description="Your gift from {data.restaurantName}."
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

  <!-- The ticket. `overflow-hidden` is what turns the two notch circles into
       cut-outs in the card's edge. -->
  <article class={['paper-card overflow-hidden text-center', liveVisible && 'ring-2 ring-primary']}>
    <header class="px-6 pt-9 pb-7 sm:px-10">
      <BrandMark name={data.restaurantName} logoKey={data.logoKey} class="mx-auto mb-5 size-16" />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">
        {#if liveVisible}
          Show this to staff
        {:else if redeemed}
          Your gift, enjoyed
        {:else}
          Your gift
        {/if}
      </h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
      <p
        class={[
          'font-display text-3xl leading-[1.1] text-balance text-primary-ink italic sm:text-4xl',
          redeemed && !liveVisible && 'opacity-50'
        ]}
      >
        {data.description}
      </p>
      {#if data.promoCode}
        <p class="mt-4 text-sm text-muted-foreground">
          {liveVisible ? 'Code for the till' : 'Code'}
          <span
            class="ms-1.5 rounded-md bg-muted px-2 py-1 font-mono text-base font-semibold tracking-wider text-foreground"
            >{data.promoCode}</span
          >
        </p>
      {/if}
    </header>

    <div class="tear" role="presentation"></div>

    <div class="relative flex flex-col items-center gap-5 px-6 pt-7 pb-8 sm:px-10">
      <!-- Always mounted so assistive tech reliably announces the text when
           it appears — a live region created together with its content is
           skipped by some screen readers. The message is stable on purpose:
           the per-second countdown below is a timer, not a status, and must
           not be re-announced on every tick. -->
      <p role="status" class="sr-only">
        {liveAnchor ? 'Gift redeemed — show this screen to the member of staff serving you.' : ''}
      </p>

      {#if liveVisible}
        <!-- The screen for staff. One huge number that is visibly counting:
             a screenshot shows a frozen one, the live page ticks down. -->
        <div class="flex w-full flex-col items-center gap-3 rounded-2xl bg-primary/10 px-6 py-6">
          <CircleCheckIcon class="size-10 text-primary-ink" />
          <!-- role="timer" is implicitly aria-live="off": the tick is for
               the eyes of staff, and screen readers already got the
               one-time announcement above. -->
          <p
            role="timer"
            class="font-display text-7xl leading-none font-semibold tracking-tight tabular-nums sm:text-8xl"
          >
            {remaining}
          </p>
          <p class="text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
            left to redeem
          </p>
          <p class="text-sm text-muted-foreground">
            Redeemed at {confirmedTime} — show this screen to the member of staff serving you.
          </p>
        </div>
      {:else if redeemed}
        <div class="relative flex w-full flex-col items-center gap-3">
          <Badge variant="outline" class="{stampBadge} text-muted-foreground">
            Redeemed{redeemedOn ? ` on ${redeemedOn}` : ''}
          </Badge>
          <!-- A rubber stamp across the stub, so a glance says it is spent. -->
          <span
            class="stamp pointer-events-none absolute top-1/2 left-1/2 font-display text-3xl font-bold tracking-[0.22em] text-primary-ink uppercase"
            aria-hidden="true"
          >
            Redeemed
          </span>
          <p class="pt-6 text-sm text-muted-foreground">
            This gift has been used. We hope it was delicious!
          </p>
        </div>
      {:else}
        <p class="text-sm text-muted-foreground">
          {#if data.canOrderOnline}
            Order online with the code at checkout, or show this to staff on your next visit.
          {:else}
            Show this to staff on your next visit — they'll apply your gift.
          {/if}
        </p>

        <div class="flex w-full flex-col items-center gap-3">
          {#if data.canOrderOnline}
            <!-- A plain form on purpose: the action answers with a redirect
                 to the restaurant's own site, and `enhance` would hand that
                 to `goto()`, which refuses to leave this origin. The POST is
                 what keeps a scanner's GET from counting as a click. -->
            <form method="post" action="?/online" class="w-full">
              <Button type="submit" size="lg" class="w-full rounded-full">
                Order online
                <ArrowUpRightIcon />
              </Button>
            </form>
          {/if}

          <AlertDialog.Root bind:open={confirmOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  size="lg"
                  variant={data.canOrderOnline ? 'outline' : 'default'}
                  class="w-full rounded-full"
                >
                  <StoreIcon />
                  Redeem in store
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Redeem this gift in store?</AlertDialog.Title>
                <AlertDialog.Description>
                  Only do this <span class="font-semibold text-foreground"
                    >in front of a member of staff</span
                  >. It uses your one-time gift for good and can't be undone — staff will want to
                  see the screen that follows.
                </AlertDialog.Description>
              </AlertDialog.Header>

              {#if failMessage}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{failMessage}</Alert.Description>
                </Alert.Root>
              {/if}

              <AlertDialog.Footer>
                <AlertDialog.Cancel>Not yet</AlertDialog.Cancel>
                <!-- Inside `Content`: it is portalled to the end of the
                     document, so a button in here is in no form that wraps
                     the dialog. Closed from the callback above. -->
                <form method="post" action="?/redeem" use:enhance={track}>
                  <Button type="submit" disabled={submitting}>
                    {#if submitting}<Spinner />{/if}
                    Yes — staff are watching
                  </Button>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </div>
      {/if}

      {#if data.isDemo && redeemed}
        <MenuRule class="w-full" glyph="◆" />
        <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full px-7">
          See the owner dashboard
          <ArrowRightIcon />
        </Button>
      {/if}
    </div>
  </article>
</GuestPage>

<style>
  /* The perforation: a dashed rule with a semicircle bitten out of each edge.
     The notches are painted in the page backdrop's colour and clipped by the
     card's overflow, so they read as cut-outs rather than as circles on top. */
  .tear {
    position: relative;
    height: 0;
    border-top: 2px dashed oklch(0.2422 0.0181 44 / 0.18);
  }
  .tear::before,
  .tear::after {
    content: '';
    position: absolute;
    top: -15px;
    width: 28px;
    height: 28px;
    border-radius: 9999px;
    background: var(--background);
    border: 1px solid oklch(0.2422 0.0181 44 / 0.1);
  }
  .tear::before {
    left: -15px;
  }
  .tear::after {
    right: -15px;
  }

  .stamp {
    transform: translate(-50%, -50%) rotate(-10deg);
    padding: 0.2em 0.5em 0.2em 0.8em;
    border: 3px double currentColor;
    border-radius: 0.5rem;
    white-space: nowrap;
    opacity: 0.85;
    mix-blend-mode: multiply;
  }
</style>
