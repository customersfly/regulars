<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { rail } from '$lib/actions/rail';
  import Results from '$lib/components/dashboard/results.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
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
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Static sample entries; the visitor's own rows are pinned on top
  const sampleActivity = [
    { icon: MousePointerClickIcon, text: 'Marco used his ordering link', when: '2h ago' },
    { icon: UserPlusIcon, text: 'New VIP signup: Elena', when: '5h ago' },
    { icon: StarIcon, text: 'Review request sent to Priya', when: 'yesterday' },
    { icon: UserPlusIcon, text: 'New VIP signup: James', when: 'yesterday' }
  ];

  // The real dashboard's tabs; the two the demo does not carry are marked
  // spans, not dead links.
  const tabs = [
    { label: 'Results', icon: TrendingUpIcon, here: true },
    { label: 'Campaigns', icon: MegaphoneIcon, here: false },
    { label: 'Settings', icon: SlidersHorizontalIcon, here: false }
  ];

  let ownRow = 'flex items-center gap-3.5 border-t border-border py-3 first:border-t-0';
  let tile = 'flex size-10 shrink-0 items-center justify-center rounded-xl';
</script>

<Seo
  title="Owner dashboard · demo"
  description="The read-only results dashboard a restaurant owner sees, seeded with sample data."
/>

<DemoStepper
  step={4}
  done={data.visitor?.clickedAt || data.visitor?.redeemedAt ? 3 : data.visitor ? 1 : 0}
/>

<!-- The owner dashboard's band, rebuilt from `dashboard/[slug]/+layout.svelte`
     rather than linked to. No "Live" chip: these numbers are generated. -->
<header class="mx-auto w-full max-w-5xl px-4 pt-7">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
    <BrandMark name={data.restaurantName} logoKey={null} size="band" tone="filled" />
    <!-- `basis-48`: on a phone the name keeps its line and the chip drops below it. -->
    <h1 class="min-w-0 flex-1 basis-48 truncate font-display text-3xl sm:text-4xl">
      {data.restaurantName}
    </h1>
    <!-- The same words the demo restaurant's real owner band wears. Charcoal,
         not the lamp: the results block below lights the one tile this screen
         is about, and a caveat is not that tile. -->
    <span
      class="rounded-full bg-foreground px-3 py-1 text-xs font-bold whitespace-nowrap text-background"
    >
      Demo &middot; sample figures
    </span>
  </div>

  <nav use:rail class="-mx-4 mt-6 overflow-x-auto rail-fade px-4" aria-label="Dashboard sections">
    <div class="inline-flex gap-1 rounded-xl bg-card p-1 shadow-hard">
      {#each tabs as { label, icon: Icon, here } (label)}
        <span
          class={cn(
            'flex items-center gap-2 rounded-[0.625rem] px-3.5 py-2 text-sm whitespace-nowrap',
            here ? 'bg-foreground font-bold text-background' : 'font-medium text-muted-foreground'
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
</header>

<div class="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
  {#if data.visitor}
    <div class="mb-6 rounded-3xl bg-card p-5 shadow-hard">
      <p class="text-sm leading-relaxed text-pretty">
        <span class="font-bold">You are in these numbers.</span>
        {data.visitor.clickedAt && data.visitor.redeemedAt
          ? 'Your signup, your link click and your in-store redemption are all counted below, on top of six months of sample data.'
          : data.visitor.clickedAt
            ? 'Your signup and your link click are both counted below, on top of six months of sample data.'
            : data.visitor.redeemedAt
              ? 'Your signup and your in-store redemption are both counted below, on top of six months of sample data.'
              : 'Your signup is counted below. Use your gift, online or in store, and its tile moves too.'}
      </p>
    </div>
  {:else}
    <p class="mb-6 max-w-prose text-sm text-muted-foreground">
      Sample data for a fictional restaurant. Walk the
      <a href="/demo" class="font-medium text-foreground underline underline-offset-4">
        guest side first
      </a>
      and your own signup and click appear here too.
    </p>
  {/if}

  <!-- The same component the owner dashboard renders, from the same shape. -->
  <Results stats={data.stats} />

  <section class="mt-6 rounded-3xl bg-card px-6 pt-5 pb-2 shadow-hard">
    <h2 class="text-xl font-bold tracking-tight">Recent activity</h2>
    <p class="mt-1 mb-2 max-w-prose text-[13px] text-muted-foreground">
      The last few things guests did, newest first. Your own rows are real; the rest are sample
      entries.
    </p>
    <ul class="flex flex-col">
      {#if data.visitor}
        {#if data.visitor.redeemedAt}
          <li class={ownRow}>
            <span class={cn(tile, 'bg-foreground text-background')}>
              <StoreIcon class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-[15px] font-medium">
                {data.visitor.name} redeemed their gift in store
                <span class="ms-1 rounded-full bg-foreground px-2 py-0.5 text-xs text-background">
                  That's you
                </span>
              </p>
              <a
                href="/demo/messages"
                class="mt-0.5 flex items-center gap-1 text-[13px] text-muted-foreground underline-offset-2 hover:underline"
              >
                <ClockIcon class="size-3" />
                Review request would follow in a day or two
              </a>
            </div>
            <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">just now</span>
          </li>
        {/if}
        {#if data.visitor.clickedAt}
          <li class={ownRow}>
            <span class={cn(tile, 'bg-foreground text-background')}>
              <MousePointerClickIcon class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-[15px] font-medium">
                {data.visitor.name} used their ordering link
                <span class="ms-1 rounded-full bg-foreground px-2 py-0.5 text-xs text-background">
                  That's you
                </span>
              </p>
              <a
                href="/demo/messages"
                class="mt-0.5 flex items-center gap-1 text-[13px] text-muted-foreground underline-offset-2 hover:underline"
              >
                <ClockIcon class="size-3" />
                Review request would follow in a day or two
              </a>
            </div>
            <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">just now</span>
          </li>
        {/if}
        <li class={ownRow}>
          <span class={cn(tile, 'bg-foreground text-background')}>
            <UserPlusIcon class="size-5" />
          </span>
          <p class="min-w-0 flex-1 text-[15px] font-medium">
            New VIP signup: {data.visitor.name}
            <span class="ms-1 rounded-full bg-foreground px-2 py-0.5 text-xs text-background">
              That's you
            </span>
          </p>
          <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">just now</span>
        </li>
      {/if}
      {#each sampleActivity as item (item.text)}
        {@const Icon = item.icon}
        <li class={ownRow}>
          <span class={cn(tile, 'bg-background text-foreground')}>
            <Icon class="size-5" />
          </span>
          <p class="min-w-0 flex-1 text-[15px]">{item.text}</p>
          <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{item.when}</span>
        </li>
      {/each}
    </ul>
  </section>

  <div class="mt-12 flex flex-col items-center gap-4 border-t-2 border-border pt-12 text-center">
    <h2 class="font-display text-[clamp(1.8rem,4vw,2.6rem)] text-balance">
      Card on the table, number on the screen.
    </h2>
    <p class="max-w-lg text-sm leading-relaxed text-pretty text-muted-foreground">
      Signup, welcome offer, reminder, the tap, the review request, and the numbers underneath.
      CustomersFly sets it up and runs it for your restaurant. You serve the food.
    </p>
    <div class="mt-1 flex flex-wrap items-center justify-center gap-3">
      <!-- Lettered in the ground colour, not the lamp: in the dark this
           control's fill is the near-white foreground, which amber cannot be
           read on. -->
      <Button
        href="/#how-it-works"
        variant="cta-inverse"
        size="cta"
        class="text-background dark:text-background"
      >
        See how it works for yours
        <ArrowRightIcon />
      </Button>
      <Button href="/{data.demoSlug}/vip" variant="outline" size="cta">
        Replay as another guest
      </Button>
    </div>
  </div>
</div>
