<script lang="ts">
  import { enhance } from '$app/forms';
  import { slide } from 'svelte/transition';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ReceiptTextIcon from '@lucide/svelte/icons/receipt-text';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let formMessage = $derived(form && 'message' in form ? form.message : null);
  let checkSaved = $derived(form && 'checkSaved' in form ? form.checkSaved : false);
  let alreadyRecorded = $derived(form && 'alreadyRecorded' in form ? form.alreadyRecorded : false);
  // A redeem attempt that failed (message present, not a redemption/recordCheck
  // result). Its own branch keeps the stale "Valid offer" + Confirm card away.
  let redeemFailed = $derived(!!formMessage && !(form && 'redeemed' in form && form.redeemed));
  let failedStatus = $derived(form && 'failedStatus' in form ? form.failedStatus : null);

  // The check-amount input hides behind a button so the confirmation reads as
  // done, not as one more required step. Component state, not the DOM, carries
  // the open flag and the typed amount across a failed save: applyAction sets
  // `form` to null for a tick before the real value, which remounts the card.
  // Both are writable deriveds rather than plain $state so they reset when the
  // device moves on to another offer — a staff phone redeems all night without
  // a full page load, and one table's half-typed amount must not follow it to
  // the next table's freshly expanded form. See docs/decisions.md §34.
  let checkOpen = $derived.by(() => {
    void data.code;
    return false;
  });
  let amountValue = $derived.by(() => {
    void data.code;
    return '';
  });
  let amountRef = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (checkOpen) amountRef?.focus();
  });

  const submitFn = () => {
    submitting = true;
    return async ({ update }: { update: () => Promise<void> }) => {
      submitting = false;
      await update();
    };
  };
</script>

<Seo title="Redeem an offer" description="Staff redemption for CustomersFly offers." />

<!-- Walkthrough chrome belongs to the demo restaurant only. Real staff see a
     plain redemption tool, and their owner dashboard doesn't exist yet. -->
{#if data.isDemo}
  <DemoStepper step={3} />
{/if}

<div class="flex flex-1 flex-col items-center px-4 py-10 sm:py-14">
  <div class="w-full max-w-md">
    {#if data.isDemo}
      <div class="mb-4 flex flex-col items-center gap-2 text-center">
        <Badge variant="outline" class="rounded-full border-primary-ink/40 text-primary-ink">
          Demo mode — no staff login needed
        </Badge>
        <p class="text-sm text-muted-foreground">
          You're now the member of staff. In a real restaurant this page stays signed in on the
          service device.
        </p>
      </div>
    {/if}

    {#if form?.redeemed}
      <!-- Redemption confirmed -->
      <Card.Root class="text-center">
        <Card.Header>
          <div
            class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <CircleCheckIcon class="size-6" />
          </div>
          {#if data.lookup && data.lookup.status !== 'not-found'}
            <Card.Description class="text-sm font-semibold tracking-[0.15em] uppercase">
              {data.lookup.restaurantName}
            </Card.Description>
          {/if}
          <Card.Title class="font-display text-2xl text-balance">Redemption confirmed</Card.Title>
          <Card.Description class="text-base">
            {#if data.lookup && data.lookup.status !== 'not-found'}
              {data.lookup.firstName}'s gift — {data.lookup.description.toLowerCase()} — is on the house.
            {:else}
              The offer has been marked as used.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-5">
          <div class="flex w-full flex-col items-center gap-1 rounded-2xl bg-primary/10 px-6 py-5">
            <!-- A no-JS POST drops ?code from the URL, so the code can be absent here. -->
            {#if data.code}
              <p class="font-mono text-2xl font-bold tracking-[0.15em]">{data.code}</p>
            {/if}
            <p class="text-sm text-muted-foreground">Marked as used &middot; one-time offer</p>
          </div>

          {#if checkSaved}
            <p
              class="flex items-center justify-center gap-1.5 text-sm font-medium text-primary-ink"
            >
              <CircleCheckIcon class="size-4" />
              Check amount recorded — thank you!
            </p>
          {:else if alreadyRecorded}
            <p class="text-sm font-medium text-muted-foreground">
              A check amount is already recorded for this visit.
            </p>
          {:else if !checkOpen}
            <div class="flex flex-col items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                class="rounded-full"
                onclick={() => (checkOpen = true)}
              >
                <ReceiptTextIcon />
                Add check amount
              </Button>
              <p class="text-xs text-muted-foreground">
                Optional — helps the owner see revenue from returning VIPs.
              </p>
            </div>
          {:else}
            <div transition:slide={{ duration: 150 }}>
              <form method="post" action="?/recordCheck" use:enhance={submitFn} class="text-start">
                <input type="hidden" name="code" value={data.code} />
                <Field.FieldGroup>
                  <Field.Field>
                    <Field.FieldLabel for="amount">
                      Check amount <span class="font-normal text-muted-foreground">(optional)</span>
                    </Field.FieldLabel>
                    <div class="flex gap-2">
                      <div class="relative flex-1">
                        <span
                          class="absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground"
                          >$</span
                        >
                        <Input
                          bind:ref={amountRef}
                          bind:value={amountValue}
                          id="amount"
                          name="amount"
                          type="number"
                          step="0.01"
                          min="0"
                          inputmode="decimal"
                          placeholder="0.00"
                          class="h-12 pl-7"
                        />
                      </div>
                      <Button type="submit" variant="outline" class="h-12" disabled={submitting}>
                        {#if submitting}<Spinner />{/if}
                        Save
                      </Button>
                    </div>
                    <Field.FieldDescription>
                      Recording the table's check lets the owner see real revenue from returning
                      VIPs.
                    </Field.FieldDescription>
                  </Field.Field>
                </Field.FieldGroup>
              </form>
            </div>
          {/if}

          {#if formMessage}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{formMessage}</Alert.Description>
            </Alert.Root>
          {/if}

          <Separator />

          {#if data.isDemo}
            <Button href="/demo/dashboard" size="lg" class="rounded-full">
              See it on the owner dashboard
              <ArrowRightIcon />
            </Button>
          {:else}
            <Button href="/redeem" size="lg" variant="outline" class="rounded-full">
              Redeem another code
            </Button>
          {/if}
        </Card.Content>
      </Card.Root>
    {:else if redeemFailed}
      <!-- A redeem attempt failed (already redeemed / expired / not found) -->
      <Card.Root class="text-center">
        <Card.Header>
          <div
            class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <CircleAlertIcon class="size-6" />
          </div>
          <Card.Title class="font-display text-2xl text-balance">
            {failedStatus === 'redeemed'
              ? 'Already redeemed'
              : failedStatus === 'expired'
                ? 'Expired'
                : "Couldn't redeem"}
          </Card.Title>
          <Card.Description class="text-base">{formMessage}</Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <form method="get" class="flex flex-col gap-3">
            <Input
              name="code"
              placeholder="SOL-XXXXXX"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck={false}
              class="h-14 text-center font-mono text-xl tracking-[0.2em] uppercase"
            />
            <Button type="submit" size="lg" class="h-14 rounded-full text-base">
              Look up another code
            </Button>
          </form>
          {#if data.isDemo}
            <Button href="/demo/dashboard" variant="outline" class="rounded-full">
              See the owner dashboard
              <ArrowRightIcon />
            </Button>
          {/if}
        </Card.Content>
      </Card.Root>
    {:else if data.lookup && data.lookup.status === 'valid'}
      <!-- Valid offer: confirm -->
      <Card.Root class="text-center">
        <Card.Header>
          <Card.Description class="text-sm font-semibold tracking-[0.15em] uppercase">
            {data.lookup.restaurantName}
          </Card.Description>
          <Card.Title class="font-display text-2xl text-balance">Valid offer</Card.Title>
          <Card.Description class="text-base text-foreground">
            {data.lookup.firstName} &middot; {data.lookup.description}
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col items-center gap-4">
          <div class="w-full rounded-2xl border border-dashed border-primary-ink/35 px-6 py-4">
            <p class="font-mono text-2xl font-bold tracking-[0.15em]">{data.code}</p>
            <p class="mt-1 text-sm text-muted-foreground">
              Valid until {data.lookup.expiresLabel} &middot; one-time use
            </p>
          </div>
          <form method="post" action="?/redeem" use:enhance={submitFn} class="w-full">
            <input type="hidden" name="code" value={data.code} />
            <Button
              type="submit"
              size="lg"
              class="h-14 w-full rounded-full text-base"
              disabled={submitting}
            >
              {#if submitting}<Spinner />{/if}
              Confirm redemption
            </Button>
          </form>
        </Card.Content>
      </Card.Root>
    {:else}
      <!-- Code entry (plus status alerts for bad lookups) -->
      <Card.Root>
        <Card.Header class="text-center">
          <div
            class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <ScanLineIcon class="size-6" />
          </div>
          <Card.Title class="font-display text-2xl text-balance">Redeem an offer</Card.Title>
          <Card.Description class="text-base">
            Scan the guest's QR code, or type their offer code below.
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          {#if data.lookup?.status === 'not-found'}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Title>Code not found</Alert.Title>
              <Alert.Description>
                No offer matches <span class="font-mono">{data.code}</span>. Check for typos and try
                again.
              </Alert.Description>
            </Alert.Root>
          {:else if data.lookup?.status === 'redeemed'}
            <Alert.Root>
              <CircleAlertIcon />
              <Alert.Title>Already redeemed</Alert.Title>
              <Alert.Description>
                This offer was used{data.lookup.redeemedLabel
                  ? ` on ${data.lookup.redeemedLabel}`
                  : ''}. Each offer works exactly once.
              </Alert.Description>
            </Alert.Root>
            {#if data.isDemo}
              <Button href="/demo/dashboard" variant="outline" class="rounded-full">
                See the owner dashboard
                <ArrowRightIcon />
              </Button>
            {/if}
          {:else if data.lookup?.status === 'expired'}
            <Alert.Root>
              <CircleAlertIcon />
              <Alert.Title>Expired</Alert.Title>
              <Alert.Description>
                This offer expired on {data.lookup.expiresLabel}.
              </Alert.Description>
            </Alert.Root>
          {/if}

          <form method="get" class="flex flex-col gap-3">
            <Input
              name="code"
              placeholder="SOL-XXXXXX"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck={false}
              class="h-14 text-center font-mono text-xl tracking-[0.2em] uppercase"
              value={data.lookup ? '' : data.code}
            />
            <Button type="submit" size="lg" class="h-14 rounded-full text-base">Look up code</Button>
          </form>
        </Card.Content>
      </Card.Root>
    {/if}
  </div>
</div>
