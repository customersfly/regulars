<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { reveal } from '$lib/actions/reveal';
  import Results from '$lib/components/dashboard/results.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { cn } from '$lib/utils';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StarIcon from '@lucide/svelte/icons/star';
  import StoreIcon from '@lucide/svelte/icons/store';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import MegaphoneIcon from '@lucide/svelte/icons/megaphone';
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
  import LockIcon from '@lucide/svelte/icons/lock';
  import PartyPopperIcon from '@lucide/svelte/icons/party-popper';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Static sample entries; the visitor's own rows are pinned on top
  const sampleActivity = [
    { icon: MousePointerClickIcon, text: 'Marco used his ordering link', when: '2h ago' },
    { icon: UserPlusIcon, text: 'New VIP signup — Elena', when: '5h ago' },
    { icon: StarIcon, text: 'Review request sent to Priya', when: 'yesterday' },
    { icon: UserPlusIcon, text: 'New VIP signup — James', when: 'yesterday' }
  ];

  /**
   * The real dashboard's own tabs, with the two the demo does not carry marked
   * as what they are.
   *
   * They are spans rather than dead links on purpose: a prospect standing on the
   * owner's screen should see that Campaigns and Settings exist — it is a large
   * part of what they would be buying — without being handed a control that
   * goes nowhere.
   */
  const tabs = [
    { label: 'Results', icon: TrendingUpIcon, here: true },
    { label: 'Campaigns', icon: MegaphoneIcon, here: false },
    { label: 'Settings', icon: SlidersHorizontalIcon, here: false }
  ];
</script>

<Seo
  title="Owner dashboard — demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
/>

<DemoStepper
  step={4}
  done={data.visitor?.clickedAt || data.visitor?.redeemedAt ? 3 : data.visitor ? 1 : 0}
/>

<!-- The owner dashboard's own header band, rebuilt here rather than linked to:
     the point of the last step is that this is the screen a real owner opens,
     so it wears the same mark, the same eyebrow and the same live chip that
     `dashboard/[slug]/+layout.svelte` gives every restaurant. -->
<header class="relative overflow-hidden border-b border-border/70 bg-card/40">
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-40 -right-24 size-96 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_60%_130%_at_25%_0%,black,transparent)] bg-size-[26px_26px] opacity-60"
    ></div>
  </div>

  <div class="relative mx-auto w-full max-w-5xl px-4 pt-7">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
      <BrandMark
        name={data.restaurantName}
        logoKey={null}
        class="size-12 text-xl ring-offset-2 sm:size-14 sm:text-2xl"
      />
      <div class="min-w-0 flex-1">
        <p class="text-[0.7rem] font-semibold tracking-[0.18em] text-primary-ink uppercase">
          Your VIP club
        </p>
        <h1 class="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl">
          {data.restaurantName}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="flex items-center gap-1.5 rounded-full border bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
        >
          <span class="relative flex size-1.5" aria-hidden="true">
            <span
              class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
            ></span>
            <span class="relative inline-flex size-1.5 rounded-full bg-primary-ink"></span>
          </span>
          Live
        </span>
        <Badge variant="secondary" class="rounded-full px-3 py-1.5">Demo &middot; read-only</Badge>
      </div>
    </div>

    <nav class="-mx-4 mt-6 overflow-x-auto px-4 pb-4" aria-label="Dashboard sections">
      <div class="inline-flex gap-1 rounded-full border bg-background/70 p-1 backdrop-blur-sm">
        {#each tabs as { label, icon: Icon, here } (label)}
          <span
            class={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap sm:px-4',
              here ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground/70'
            )}
            aria-current={here ? 'page' : undefined}
          >
            <Icon class="size-4" />
            {label}
            {#if !here}
              <LockIcon class="size-3" aria-label="not in the demo" />
            {/if}
          </span>
        {/each}
      </div>
    </nav>
  </div>
</header>

<div class="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
  {#if data.visitor}
    <!-- The walkthrough's payoff: the visitor's own two events, named, above
         the numbers they moved. -->
    <div
      use:reveal
      class="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-primary-ink/25 bg-primary/8 px-5 py-4"
    >
      <PartyPopperIcon class="size-5 shrink-0 text-primary-ink" />
      <p class="min-w-0 flex-1 text-sm leading-relaxed text-pretty">
        <span class="font-semibold">You are in these numbers.</span>
        {data.visitor.clickedAt && data.visitor.redeemedAt
          ? 'Your signup, your link click and your in-store redemption are all counted below, on top of six months of sample data.'
          : data.visitor.clickedAt
            ? 'Your signup and your link click are both counted below, on top of six months of sample data.'
            : data.visitor.redeemedAt
              ? 'Your signup and your in-store redemption are both counted below, on top of six months of sample data.'
              : 'Your signup is counted below. Use your gift — online or in store — and its tile moves too.'}
      </p>
    </div>
  {:else}
    <p use:reveal class="mb-6 text-sm text-muted-foreground">
      Sample data for a fictional restaurant. Walk the
      <a href="/demo" class="font-medium text-foreground underline underline-offset-4">
        guest side first
      </a>
      and your own signup and click appear here too.
    </p>
  {/if}

  <!-- The same component the owner dashboard renders, from the same shape. -->
  <Results stats={data.stats} />

  <div use:reveal class="mt-6">
    <Card.Root class="gap-2">
      <Card.Header>
        <Card.Title class="text-base">Recent activity</Card.Title>
        <!-- The rows below "That's you" are written by hand, not read from the
             generated history, so the card says so rather than passing them
             off as events. -->
        <Card.Description>
          The last few things guests did, newest first. Your own rows are real; the rest are
          sample entries.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <ul class="flex flex-col">
          {#if data.visitor}
            {#if data.visitor.redeemedAt}
              <li
                class="flex items-start gap-3 rounded-xl bg-primary/8 px-3 py-2.5 ring-1 ring-primary-ink/15"
              >
                <StoreIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
                <div class="min-w-0 flex-1 text-sm">
                  {data.visitor.name} redeemed their gift in store
                  <Badge class="ms-1 rounded-full">That's you</Badge>
                  <a
                    href="/demo/messages"
                    class="mt-1 flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
                  >
                    <ClockIcon class="size-3" />
                    Review request would follow in a day or two
                  </a>
                </div>
                <span class="shrink-0 text-xs text-muted-foreground/70">just now</span>
              </li>
            {/if}
            {#if data.visitor.clickedAt}
              <li
                class="flex items-start gap-3 rounded-xl bg-primary/8 px-3 py-2.5 ring-1 ring-primary-ink/15"
              >
                <MousePointerClickIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
                <div class="min-w-0 flex-1 text-sm">
                  {data.visitor.name} used their ordering link
                  <Badge class="ms-1 rounded-full">That's you</Badge>
                  <a
                    href="/demo/messages"
                    class="mt-1 flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
                  >
                    <ClockIcon class="size-3" />
                    Review request would follow in a day or two
                  </a>
                </div>
                <span class="shrink-0 text-xs text-muted-foreground/70">just now</span>
              </li>
            {/if}
            <li
              class="mt-1 flex items-start gap-3 rounded-xl bg-primary/8 px-3 py-2.5 ring-1 ring-primary-ink/15"
            >
              <UserPlusIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
              <p class="min-w-0 flex-1 text-sm">
                New VIP signup — {data.visitor.name}
                <Badge class="ms-1 rounded-full">That's you</Badge>
              </p>
              <span class="shrink-0 text-xs text-muted-foreground/70">just now</span>
            </li>
          {/if}
          {#each sampleActivity as item (item.text)}
            {@const Icon = item.icon}
            <li class="flex items-start gap-3 px-3 py-2.5">
              <Icon class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <p class="min-w-0 flex-1 text-sm text-muted-foreground">{item.text}</p>
              <span class="shrink-0 text-xs text-muted-foreground/70">{item.when}</span>
            </li>
          {/each}
        </ul>
      </Card.Content>
    </Card.Root>
  </div>

  <div
    use:reveal
    class="grain relative mt-12 flex flex-col items-center gap-4 overflow-hidden rounded-[2rem] border bg-card px-6 py-12 text-center"
  >
    <div
      class="pointer-events-none absolute -top-24 left-1/2 size-96 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      aria-hidden="true"
    ></div>
    <p class="relative text-xs font-semibold tracking-[0.22em] text-primary-ink uppercase">
      {data.visitor ? 'That was all four steps' : 'The end of the loop'}
    </p>
    <h2
      class="relative font-display text-[clamp(1.8rem,4vw,2.6rem)] leading-tight font-semibold tracking-tight text-balance"
    >
      Card on the table, number on the screen.
    </h2>
    <p class="relative max-w-lg text-sm leading-relaxed text-pretty text-muted-foreground">
      Signup, welcome offer, reminder, the tap, the review request, and the numbers underneath.
      CustomersFly sets it up and runs it for your restaurant — you serve the food.
    </p>
    <div class="relative mt-1 flex flex-wrap items-center justify-center gap-3">
      <Button href="/#how-it-works" size="lg" class="rounded-full">
        See how it works for yours
        <ArrowRightIcon />
      </Button>
      <Button href="/{data.demoSlug}/vip" variant="outline" class="rounded-full">
        Replay as another guest
      </Button>
    </div>
  </div>
</div>
