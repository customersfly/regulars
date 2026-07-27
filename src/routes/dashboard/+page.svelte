<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import { Separator } from '$lib/components/ui/separator';
  import * as Card from '$lib/components/ui/card';
  import UsersIcon from '@lucide/svelte/icons/users';
  import MailIcon from '@lucide/svelte/icons/mail';
  import TicketCheckIcon from '@lucide/svelte/icons/ticket-check';
  import RepeatIcon from '@lucide/svelte/icons/repeat';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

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
      value: num.format(m.repeatVisits),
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
</div>
