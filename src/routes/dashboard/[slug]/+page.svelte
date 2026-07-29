<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import UsersIcon from '@lucide/svelte/icons/users';
  import MailIcon from '@lucide/svelte/icons/mail';
  import TicketCheckIcon from '@lucide/svelte/icons/ticket-check';
  import RepeatIcon from '@lucide/svelte/icons/repeat';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let rotateOpen = $state(false);

  let message = $derived(form && 'message' in form ? form.message : null);
  let credential = $derived(form && 'credential' in form ? form : null);

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      // Deliberately never closes the dialog: the new password is shown once,
      // inside it, and an auto-close would lose it. The owner dismisses it once
      // they have written it down — same as the admin dialog.
      await update({ reset: result.type === 'success' });
    };
  }

  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });
  const num = new Intl.NumberFormat('en-US');
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  let m = $derived(data.metrics);
  let r = $derived(data.reviews);

  let stats = $derived([
    {
      icon: UsersIcon,
      label: 'VIP signups',
      value: num.format(m.signups),
      sub: `+${num.format(m.signupsThisWeek)} this week`
    },
    {
      icon: MailIcon,
      label: 'Welcome offers sent',
      value: num.format(m.welcomeSent),
      sub: 'one per new VIP'
    },
    {
      icon: TicketCheckIcon,
      label: 'Offers redeemed',
      value: num.format(m.redeemed),
      sub:
        m.redemptionRate === null
          ? 'no offers issued yet'
          : `${Math.round(m.redemptionRate * 100)}% redemption rate`
    },
    {
      icon: RepeatIcon,
      label: 'Repeat visits confirmed',
      // Deliberately the same number as redemptions: a confirmed redemption is
      // the confirmed return visit, and there is no second source for it. The
      // sub-line says so, since two tiles showing one number reads as a bug.
      value: num.format(m.redeemed),
      sub: 'every redemption is a guest who came back'
    }
  ]);
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div use:reveal class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="font-display text-3xl font-semibold tracking-tight">{data.restaurantName}</h1>
      <Badge variant="secondary" class="rounded-full">Your results</Badge>
      {#if data.paused}
        <Badge variant="destructive" class="rounded-full">Campaign paused</Badge>
      {/if}
    </div>
    <p class="text-sm text-muted-foreground">
      {#if data.paused}
        Automated messages are paused. Your signup page is still live and still collecting VIPs.
      {:else}
        Your VIP club, from signup to return visit.
      {/if}
    </p>
  </div>

  <div class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {#each stats as stat, i (stat.label)}
      {@const Icon = stat.icon}
      <div use:reveal={i * 60}>
        <Card.Root class="gap-2">
          <Card.Header>
            <div class="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon class="size-4 text-primary-ink" />
              {stat.label}
            </div>
          </Card.Header>
          <Card.Content>
            <p class="text-3xl font-semibold tracking-tight">{stat.value}</p>
            <p class="mt-1 text-xs text-muted-foreground">{stat.sub}</p>
          </Card.Content>
        </Card.Root>
      </div>
    {/each}
  </div>

  <div class="mt-4 grid gap-4 lg:grid-cols-2">
    <div use:reveal>
      <Card.Root class="h-full gap-2">
        <Card.Header>
          <Card.Title class="text-base">Revenue from returning VIPs</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <div>
            <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Recorded
            </p>
            <p class="text-3xl font-semibold tracking-tight">
              {money.format(m.recordedCents / 100)}
            </p>
            <p class="mt-1 text-xs text-muted-foreground">
              Sum of check amounts entered at redemption
            </p>
          </div>
          <Separator />
          <div>
            <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Estimated
            </p>
            {#if m.avgCheckCents > 0}
              <p class="text-2xl font-semibold tracking-tight text-muted-foreground">
                {money.format(m.estimatedCents / 100)}
              </p>
              <p class="mt-1 text-xs text-muted-foreground">
                Recorded + redemptions without a check × average check
              </p>
            {:else}
              <p class="mt-1 text-xs text-muted-foreground">
                Ask CustomersFly to set your average check and we'll estimate the revenue from
                redemptions where no check amount was entered.
              </p>
            {/if}
          </div>
        </Card.Content>
      </Card.Root>
    </div>

    <div use:reveal={60}>
      <Card.Root class="h-full gap-2">
        <Card.Header>
          <Card.Title class="text-base">Reviews</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <div>
            <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Requests sent
            </p>
            <p class="text-2xl font-semibold tracking-tight">
              {num.format(m.reviewRequestsSent)}
            </p>
            <p class="mt-1 text-xs text-muted-foreground">
              Sent the day after a guest redeems
            </p>
          </div>

          {#if data.hasPlaceId}
            <Separator />
            <div>
              <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Google reviews
              </p>
              {#if !r}
                <p class="mt-1 text-sm text-muted-foreground">
                  We'll start tracking your Google reviews within a day.
                </p>
              {:else}
                <div class="flex flex-wrap items-center gap-2">
                  <p class="text-2xl font-semibold tracking-tight">{num.format(r.current)}</p>
                  {#if r.readings > 1 && r.current > r.start}
                    <Badge variant="secondary" class="rounded-full">
                      +{num.format(r.current - r.start)} since we started counting
                    </Badge>
                  {/if}
                  {#if r.rating !== null}
                    <span class="text-sm text-muted-foreground">{r.rating} average</span>
                  {/if}
                </div>
                <p class="mt-1 text-xs text-muted-foreground">
                  {#if r.readings > 1}
                    Started at {num.format(r.start)} · updated {day.format(new Date(r.updatedAt))}
                  {:else}
                    Tracking since {day.format(new Date(r.since))} — your net new reviews appear
                    from tomorrow.
                  {/if}
                </p>
              {/if}
            </div>
          {/if}
        </Card.Content>
      </Card.Root>
    </div>
  </div>

  <div use:reveal class="mt-4">
    <Card.Root class="gap-2">
      <Card.Header>
        <Card.Title class="text-base">Staff login</Card.Title>
        <Card.Description>
          The shared login your team uses to redeem offers. One per restaurant, meant to stay
          signed in on the device at the counter.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        <div>
          <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Sign-in name
          </p>
          <p class="font-mono text-sm">{data.staff.email}</p>
          <p class="mt-1 text-xs text-muted-foreground">
            It's a name to type, not an inbox — nothing is delivered there.
          </p>
        </div>

        <AlertDialog.Root bind:open={rotateOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="outline" size="sm" class="w-fit">
                <KeyRoundIcon />
                {data.staff.exists ? 'Set a new password' : 'Create the staff login'}
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>
                {data.staff.exists ? 'Set a new staff password?' : 'Create the staff login?'}
              </AlertDialog.Title>
              <AlertDialog.Description>
                {#if data.staff.exists}
                  A new password is generated and shown once here. Everyone signed in with the old
                  one is signed out, including the device at the counter — best done between
                  shifts.
                {:else}
                  Your team signs in as {data.staff.email} with a generated password, shown once
                  here.
                {/if}
              </AlertDialog.Description>
            </AlertDialog.Header>

            {#if message}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{message}</Alert.Description>
              </Alert.Root>
            {:else if credential}
              <Alert.Root>
                <CircleCheckIcon />
                <Alert.Description>
                  Password {credential.rotated ? 'changed' : 'created'}. Write it down — this is the
                  only time it's shown.
                  <span class="mt-1 block font-mono text-base font-bold tracking-[0.1em]">
                    {credential.password}
                  </span>
                </Alert.Description>
              </Alert.Root>
            {/if}

            <AlertDialog.Footer>
              <AlertDialog.Cancel>{credential ? 'Done' : 'Cancel'}</AlertDialog.Cancel>
              <form method="post" action="?/rotateStaff" use:enhance={track}>
                <Button type="submit" disabled={submitting}>
                  {#if submitting}<Spinner />{/if}
                  {credential
                    ? 'Generate another'
                    : data.staff.exists
                      ? 'Set a new password'
                      : 'Create it'}
                </Button>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      </Card.Content>
    </Card.Root>
  </div>
</div>
