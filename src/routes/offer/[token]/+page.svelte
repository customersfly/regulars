<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { LIVE_WINDOW_MS, ago, isLive, liveElapsedMs, type LiveAnchor } from '$lib/offer-live';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import GiftIcon from '@lucide/svelte/icons/gift';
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

{#if data.isDemo}
  <DemoStepper step={2} />
{/if}

<div class="flex flex-1 flex-col items-center px-4 py-10 sm:py-14">
  <div class="w-full max-w-md">
    {#if data.isDemo}
      <p class="mb-4 text-center text-sm text-muted-foreground">
        This is the hosted offer page the welcome text and email both link to.
      </p>
    {/if}

    <Card.Root class="text-center">
      <Card.Header>
        <div
          class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          <GiftIcon class="size-6" />
        </div>
        <Card.Description class="text-sm font-semibold tracking-[0.15em] uppercase">
          {data.restaurantName}
        </Card.Description>
        <Card.Title class="font-display text-2xl text-balance">
          {data.firstName}'s welcome gift
        </Card.Title>
        <Card.Description class="text-base text-foreground">{data.description}</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-center gap-5">
        <!-- Always mounted so assistive tech reliably announces the text when
             it appears — a live region created together with its content is
             skipped by some screen readers. The message is stable on purpose:
             the per-second counter below is a timer, not a status, and must
             not be re-announced on every tick. -->
        <p role="status" class="sr-only">
          {liveAnchor ? 'Offer redeemed — show this screen to the member of staff serving you.' : ''}
        </p>
        {#if status === 'active'}
          <Badge variant="secondary" class="rounded-full">Active</Badge>
        {:else if status === 'redeemed'}
          <Badge variant="outline" class="rounded-full">
            Redeemed{data.redeemedLabel ? ` on ${data.redeemedLabel}` : ''}
          </Badge>
        {:else}
          <Badge variant="destructive" class="rounded-full">Expired</Badge>
        {/if}

        <div
          class="mx-auto w-44 rounded-2xl border border-dashed border-primary-ink/35 bg-white p-4 [&_svg]:size-full"
          class:opacity-40={status !== 'active'}
        >
          <!-- Safe: SVG generated server-side by uqr from our own redeem URL, never user input -->
          {@html data.qrSvg}
        </div>

        <div>
          <p class="font-mono text-2xl font-bold tracking-[0.15em]">{data.code}</p>
          <p class="mt-1 text-sm text-muted-foreground">
            Valid until {data.expiresLabel} &middot; one-time use
          </p>
        </div>

        <Separator />

        {#if status === 'active'}
          {#if data.isDemo}
            <p class="text-sm text-muted-foreground">
              At the restaurant, a member of staff scans this QR code. In the demo,
              <span class="font-medium text-foreground">you play the staff role</span> — scan it with
              a second device, or continue here.
            </p>
            <Button href="/redeem?code={data.code}" size="lg" class="rounded-full">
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
                    >, so they can see it. It uses your one-time offer for good and can't be undone
                    — staff will want to see the confirmation screen on your phone.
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
            <div class="flex w-full flex-col items-center gap-2 rounded-2xl bg-primary/10 px-6 py-5">
              <CircleCheckIcon class="size-10 text-primary-ink" />
              <!-- role="timer" is implicitly aria-live="off": the tick is for
                   the eyes of staff, and screen readers already got the
                   one-time announcement above. -->
              <p role="timer" class="text-base font-semibold">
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
            <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full">
              See the owner dashboard
              <ArrowRightIcon />
            </Button>
          {/if}
        {:else}
          <p class="text-sm text-muted-foreground">
            This offer expired on {data.expiresLabel}.
          </p>
        {/if}
      </Card.Content>
    </Card.Root>

    <p class="mt-6 text-center text-xs text-muted-foreground">
      Powered by <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>
