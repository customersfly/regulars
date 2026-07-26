<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import * as Card from '$lib/components/ui/card';
  import UsersIcon from '@lucide/svelte/icons/users';
  import MailIcon from '@lucide/svelte/icons/mail';
  import TicketCheckIcon from '@lucide/svelte/icons/ticket-check';
  import RepeatIcon from '@lucide/svelte/icons/repeat';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });
  const num = new Intl.NumberFormat('en-US');

  let m = $derived(data.metrics);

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
      sub: `${Math.round(m.redemptionRate * 100)}% redemption rate`
    },
    {
      icon: RepeatIcon,
      label: 'Repeat visits confirmed',
      value: num.format(m.repeatVisits),
      sub: 'guests who came back'
    }
  ]);

  // Static sample entries; the visitor's own rows are pinned on top
  const sampleActivity = [
    { icon: TicketCheckIcon, text: 'Marco redeemed a welcome offer · $74 check', when: '2h ago' },
    { icon: UserPlusIcon, text: 'New VIP signup — Elena', when: '5h ago' },
    { icon: StarIcon, text: 'Review request sent to Priya', when: 'yesterday' },
    { icon: UserPlusIcon, text: 'New VIP signup — James', when: 'yesterday' }
  ];
</script>

<Seo
  title="Owner dashboard — demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
/>

<DemoStepper step={4} />

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div use:reveal class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="font-display text-3xl font-semibold tracking-tight">{data.restaurantName}</h1>
      <Badge variant="secondary" class="rounded-full">Owner view &middot; read-only</Badge>
    </div>
    <p class="text-sm text-muted-foreground">
      Sample data plus your live demo activity — this is the dashboard a real owner checks.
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

  <div class="mt-4 grid gap-4 lg:grid-cols-3">
    <div use:reveal class="lg:col-span-1">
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
            <p class="text-2xl font-semibold tracking-tight text-muted-foreground">
              {money.format(m.estimatedCents / 100)}
            </p>
            <p class="mt-1 text-xs text-muted-foreground">
              Recorded + redemptions without a check × average check
            </p>
          </div>
        </Card.Content>
      </Card.Root>
    </div>

    <div use:reveal={60} class="lg:col-span-1">
      <Card.Root class="h-full gap-2">
        <Card.Header>
          <Card.Title class="text-base">Reviews</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <div class="flex items-end justify-between">
            <div>
              <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Requests sent
              </p>
              <p class="text-2xl font-semibold tracking-tight">
                {num.format(m.reviewRequestsSent)}
              </p>
            </div>
            <div class="text-end">
              <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Link clicks
              </p>
              <p class="text-2xl font-semibold tracking-tight">{num.format(m.reviewLinkClicks)}</p>
            </div>
          </div>
          <Separator />
          <div>
            <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Google reviews
            </p>
            <div class="mt-1 flex items-center gap-2">
              <p class="text-2xl font-semibold tracking-tight">{num.format(m.googleCurrent)}</p>
              <Badge variant="secondary" class="rounded-full">
                +{num.format(m.googleCurrent - m.googleStart)} since launch
              </Badge>
            </div>
            <p class="mt-1 text-xs text-muted-foreground">Started at {num.format(m.googleStart)}</p>
          </div>
        </Card.Content>
      </Card.Root>
    </div>

    <div use:reveal={120} class="lg:col-span-1">
      <Card.Root class="h-full gap-2">
        <Card.Header>
          <Card.Title class="text-base">Recent activity</Card.Title>
        </Card.Header>
        <Card.Content>
          <ul class="flex flex-col gap-3">
            {#if data.visitor}
              {#if data.visitor.redeemedAt}
                <li class="flex items-start gap-2.5">
                  <TicketCheckIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
                  <div class="flex-1 text-sm">
                    {data.visitor.firstName} redeemed a welcome offer{data.visitor.checkAmountCents
                      ? ` · ${money.format(data.visitor.checkAmountCents / 100)} check`
                      : ''}
                    <Badge class="ms-1 rounded-full">That's you</Badge>
                    <a
                      href="/demo/messages"
                      class="mt-1 flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
                    >
                      <ClockIcon class="size-3" />
                      Review request scheduled for tomorrow
                    </a>
                  </div>
                </li>
              {/if}
              <li class="flex items-start gap-2.5">
                <UserPlusIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
                <p class="flex-1 text-sm">
                  New VIP signup — {data.visitor.firstName}
                  <Badge class="ms-1 rounded-full">That's you</Badge>
                </p>
              </li>
            {/if}
            {#each sampleActivity as item (item.text)}
              {@const Icon = item.icon}
              <li class="flex items-start gap-2.5">
                <Icon class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p class="flex-1 text-sm text-muted-foreground">{item.text}</p>
                <span class="text-xs text-muted-foreground/70">{item.when}</span>
              </li>
            {/each}
          </ul>
        </Card.Content>
      </Card.Root>
    </div>
  </div>

  <div
    use:reveal
    class="mt-12 flex flex-col items-center gap-4 rounded-3xl border bg-card px-6 py-10 text-center"
  >
    <h2 class="font-display text-2xl font-semibold tracking-tight text-balance">
      That's the whole loop — and it runs itself.
    </h2>
    <p class="max-w-lg text-sm leading-relaxed text-muted-foreground">
      Signup, welcome gift, reminder, redemption, review request, results. CustomersFly sets it up
      and runs it for your restaurant — you just serve great food.
    </p>
    <div class="flex flex-wrap items-center justify-center gap-3">
      <Button href="/trattoria-sole/vip" variant="outline" class="rounded-full">
        Replay the demo
      </Button>
      <Button href="/#how-it-works" class="rounded-full">
        See how it works for your restaurant
        <ArrowRightIcon />
      </Button>
    </div>
  </div>
</div>
