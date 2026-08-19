<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { LIVE_WINDOW_MS, ago, isLive, liveElapsedMs, type LiveAnchor } from '$lib/offer-live';
  import { firstName } from '$lib/guest-name';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let confirmOpen = $state(false);
  let submitting = $state(false);

  let failMessage = $derived(form && 'message' in form ? form.message : null);

  // The redemption instant mapped onto this device's clock (see offer-live.ts
  // for why an age and not an instant). Never cleared once set: the anchor is
  // what keeps the page saying "redeemed" even if the post-action re-fetch
  // failed — only the live *panel* expires, via `isLive` below.
  let liveAnchor = $state<LiveAnchor | null>(null);

  // A recently-redeemed offer enters the live state from the load too — that
  // is what lets the confirmation survive a reload, and what shows the live
  // screen when staff redeem the code while the guest is looking at the page.
  $effect(() => {
    if (liveAnchor === null && data.redeemedAgoMs !== null && data.redeemedAgoMs < LIVE_WINDOW_MS) {
      liveAnchor = { clientMs: Date.now(), ageMs: data.redeemedAgoMs };
    }
  });

  // The badge, QR and copy all follow this rather than data.status directly:
  // the redemption is real the moment the action succeeds, and the page must
  // say so even if the post-action re-fetch is still in flight (or failed).
  let status = $derived(liveAnchor ? ('redeemed' as const) : data.status);

  // Ticks every second while the live panel is up, so staff see a counter that
  // is visibly alive rather than a screenshot. When the window closes,
  // `liveVisible` flips false, the effect re-runs, and its cleanup stops the
  // interval — the panel drops to the plain badge and nothing keeps ticking.
  let now = $state(Date.now());
  let liveVisible = $derived(isLive(liveAnchor, now));
  $effect(() => {
    if (!liveVisible) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let elapsedMs = $derived(liveAnchor ? liveElapsedMs(liveAnchor, now) : 0);

  // Device-local on purpose: staff and guest are in the same room, and this
  // renders only after hydration. Derived from the anchor, not the server's
  // epoch ms, so it agrees with the clock on the phone staff are looking at.
  // Stored dates elsewhere on the page stay server-formatted in the
  // restaurant's zone.
  let confirmedTime = $derived(
    liveAnchor
      ? new Date(liveAnchor.clientMs - liveAnchor.ageMs).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit'
        })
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
      // the moment the response arrived — the success screen must not wait on
      // the load re-fetch `update()` starts — and carries the server-computed
      // age, so the awaited review-request send's latency shortens the
      // remaining window instead of quietly extending it.
      if (result.type === 'success') {
        confirmOpen = false;
        const age = result.data?.redeemedAgoMs;
        liveAnchor = { clientMs: Date.now(), ageMs: typeof age === 'number' ? age : 0 };
      }
      await update();
      // `update()` only re-fetches load data on success; after a refusal the
      // page must stop claiming the offer is active, so re-fetch here. If the
      // fresh status closes the dialog's branch, the page now explains the
      // state itself; on a 429 the offer is still active, so the dialog stays
      // open showing the message.
      if (result.type === 'failure') await invalidateAll();
    };
  }
</script>

<Seo
  title="Your {data.restaurantName} offer"
  description="Your welcome gift from {data.restaurantName}."
/>

<GuestPage>
  {#snippet stepper()}
    {#if data.isDemo}
      <DemoStepper step={2} tone="paper" />
    {/if}
  {/snippet}

  {#if data.isDemo}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is the hosted offer page the welcome text and email both link to.
    </p>
  {/if}

  <!-- The offer is a ticket: the gift above a perforated tear line, the stub —
       QR and code, what staff actually scan — below it. `overflow-hidden` is
       what turns the two notch circles into cut-outs in the card's edge. -->
  <article class="paper-card overflow-hidden text-center">
    <header class="px-6 pt-9 pb-7 sm:px-10">
      <BrandMark name={data.restaurantName} logoKey={data.logoKey} class="mx-auto mb-5 size-16" />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">
        {firstName(data.name)}'s welcome gift
      </h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
      <p class="font-display text-3xl leading-[1.1] text-balance text-primary-ink italic sm:text-4xl">
        {data.description}
      </p>
    </header>

    <div class="tear" role="presentation"></div>

    <div class="flex flex-col items-center gap-5 px-6 pt-7 pb-8 sm:px-10">
      <!-- Always mounted so assistive tech reliably announces the text when
           it appears — a live region created together with its content is
           skipped by some screen readers. The message is stable on purpose:
           the per-second counter below is a timer, not a status, and must
           not be re-announced on every tick. -->
      <p role="status" class="sr-only">
        {liveAnchor ? 'Offer redeemed — show this screen to the member of staff serving you.' : ''}
      </p>

      {#if status === 'active'}
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-primary-ink/25 bg-primary/15 px-3 py-1 text-xs font-semibold tracking-[0.18em] text-primary-ink uppercase"
        >
          <span class="size-1.5 rounded-full bg-primary-ink" aria-hidden="true"></span>
          Active
        </span>
      {:else if status === 'redeemed'}
        <span
          class="inline-flex items-center rounded-full border border-foreground/15 px-3 py-1 text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase"
        >
          Redeemed{data.redeemedLabel ? ` on ${data.redeemedLabel}` : ''}
        </span>
      {:else}
        <span
          class="inline-flex items-center rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-semibold tracking-[0.18em] text-destructive uppercase"
        >
          Expired
        </span>
      {/if}

      <div class="relative">
        <div
          class="mx-auto w-44 rounded-2xl border border-dashed border-primary-ink/35 bg-white p-4 shadow-[0_12px_24px_-18px] shadow-foreground/50 [&_svg]:size-full"
          class:opacity-40={status !== 'active'}
        >
          <!-- Safe: SVG generated server-side by uqr from our own redeem URL, never user input -->
          {@html data.qrSvg}
        </div>
        {#if status !== 'active'}
          <!-- A rubber stamp across the code, so a glance says the stub is spent. -->
          <span
            class={[
              'stamp pointer-events-none absolute top-1/2 left-1/2 font-display text-xl font-bold tracking-[0.22em] uppercase',
              status === 'redeemed' ? 'text-primary-ink' : 'text-destructive'
            ]}
            aria-hidden="true"
          >
            {status}
          </span>
        {/if}
      </div>

      <div>
        <p class="font-mono text-3xl font-bold tracking-[0.2em]">{data.code}</p>
        <p class="mt-1.5 text-sm text-muted-foreground">
          Valid until {data.expiresLabel} &middot; one-time use
        </p>
      </div>

      <MenuRule class="w-full" glyph="◆" />

      {#if status === 'active'}
        {#if data.isDemo}
          <p class="text-sm text-muted-foreground">
            At the restaurant, a member of staff scans this QR code. In the demo,
            <span class="font-medium text-foreground">you play the staff role</span> — scan it with
            a second device, or continue here.
          </p>
          <Button href="/redeem?code={data.code}" size="lg" class="rounded-full px-7">
            Redeem it as staff
            <ArrowRightIcon />
          </Button>
        {:else}
          <p class="text-sm text-muted-foreground">
            Show this page to a member of staff on your next visit — they'll scan the code and
            apply your gift.
          </p>
        {/if}

        <div class="flex flex-col items-center gap-2">
          <p class="text-xs text-muted-foreground">
            {#if data.isDemo}
              Guests can also mark the offer redeemed themselves, in front of staff — try that
              instead if you like.
            {:else}
              Staff can't scan right now? Mark it redeemed yourself — in front of staff, so they
              can see it.
            {/if}
          </p>
          <AlertDialog.Root bind:open={confirmOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" size="sm" class="rounded-full">
                  Mark it redeemed myself
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Mark this offer as redeemed?</AlertDialog.Title>
                <AlertDialog.Description>
                  Only do this <span class="font-semibold text-foreground"
                    >in front of a member of staff</span
                  >, so they can see it. It uses your one-time offer for good and can't be undone —
                  staff will want to see the confirmation screen on your phone.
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
                <form method="post" action="?/selfRedeem" use:enhance={track}>
                  <Button type="submit" disabled={submitting}>
                    {#if submitting}<Spinner />{/if}
                    Yes — staff are watching
                  </Button>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </div>
      {:else if status === 'redeemed'}
        {#if liveVisible}
          <div
            class="flex w-full flex-col items-center gap-2 rounded-2xl border border-primary-ink/25 bg-primary/10 px-6 py-5"
          >
            <CircleCheckIcon class="size-10 text-primary-ink" />
            <!-- role="timer" is implicitly aria-live="off": the tick is for
                 the eyes of staff, and screen readers already got the
                 one-time announcement above. -->
            <p role="timer" class="font-display text-xl font-semibold">
              Redeemed {ago(elapsedMs)}
            </p>
            <p class="text-sm text-muted-foreground">
              Confirmed at {confirmedTime} — show this screen to the member of staff serving you.
            </p>
          </div>
        {:else}
          <p class="text-sm text-muted-foreground">
            This offer has already been used — we hope it was delicious!
          </p>
        {/if}
        {#if data.isDemo}
          <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full px-7">
            See the owner dashboard
            <ArrowRightIcon />
          </Button>
        {/if}
      {:else}
        <p class="text-sm text-muted-foreground">
          This offer expired on {data.expiresLabel}.
        </p>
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
