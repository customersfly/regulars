<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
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
          <Card.Title class="text-2xl">Redemption confirmed</Card.Title>
          <Card.Description class="text-base">
            {#if data.lookup && data.lookup.status !== 'not-found'}
              {data.lookup.firstName}'s gift — {data.lookup.description.toLowerCase()} — is on the house.
            {:else}
              The offer has been marked as used.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-5">
          {#if checkSaved}
            <p class="text-sm font-medium">Check amount recorded — thank you!</p>
          {:else if alreadyRecorded}
            <p class="text-sm font-medium text-muted-foreground">
              A check amount is already recorded for this visit.
            </p>
          {:else}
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
                        id="amount"
                        name="amount"
                        type="number"
                        step="0.01"
                        min="0"
                        inputmode="decimal"
                        placeholder="0.00"
                        class="pl-7"
                      />
                    </div>
                    <Button type="submit" variant="outline" disabled={submitting}>
                      {#if submitting}<Spinner />{/if}
                      Save
                    </Button>
                  </div>
                  <Field.FieldDescription>
                    Recording the table's check lets the owner see real revenue from returning VIPs.
                  </Field.FieldDescription>
                </Field.Field>
              </Field.FieldGroup>
            </form>
          {/if}

          {#if formMessage}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{formMessage}</Alert.Description>
            </Alert.Root>
          {/if}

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
      <Card.Root>
        <Card.Header class="text-center">
          <div
            class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <CircleAlertIcon class="size-6" />
          </div>
          <Card.Title class="text-2xl">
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
              class="h-12 text-center font-mono text-lg tracking-[0.15em] uppercase"
            />
            <Button type="submit" size="lg" class="h-12 rounded-full">Look up another code</Button>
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
          <Card.Title class="text-2xl">Valid offer</Card.Title>
          <Card.Description class="text-base text-foreground">
            {data.lookup.firstName} &middot; {data.lookup.description}
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col items-center gap-4">
          <p class="font-mono text-xl font-bold tracking-[0.15em]">{data.code}</p>
          <p class="text-sm text-muted-foreground">
            Valid until {data.lookup.expiresLabel} &middot; one-time use
          </p>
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
          <Card.Title class="text-2xl">Redeem an offer</Card.Title>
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
              class="h-12 text-center font-mono text-lg tracking-[0.15em] uppercase"
              value={data.lookup ? '' : data.code}
            />
            <Button type="submit" size="lg" class="h-12 rounded-full">Look up code</Button>
          </form>
        </Card.Content>
      </Card.Root>
    {/if}
  </div>
</div>
