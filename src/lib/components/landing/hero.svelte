<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Badge } from '$lib/components/ui/badge';
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import MailIcon from '@lucide/svelte/icons/mail';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import FakeQr from '$lib/components/landing/fake-qr.svelte';

  const marqueeItems = [
    'VIP signups',
    'Welcome offers',
    'Tracked ordering links',
    'Review requests',
    'Birthday clubs',
    'Win-back campaigns',
    'Owner dashboard'
  ];
</script>

<section class="relative -mt-17 overflow-hidden pt-17">
  <!-- warm ambient background -->
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-32 -right-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute top-1/3 -left-48 size-112 rounded-full bg-accent/60 blur-3xl dark:bg-accent/25"
    ></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_60%_at_50%_35%,black,transparent)] bg-size-[28px_28px] opacity-[0.5]"
    ></div>
  </div>

  <div
    class="relative mx-auto grid w-full max-w-6xl items-center gap-16 px-6 pt-16 pb-20 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:pt-28 lg:pb-28"
  >
    <div class="flex max-w-2xl flex-col items-start gap-7">
      <div use:reveal>
        <Badge
          variant="secondary"
          class="h-auto gap-2 rounded-full px-3.5 py-1.5 text-[0.8rem] font-medium whitespace-normal"
        >
          <span class="relative flex size-2">
            <span
              class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
            ></span>
            <span class="relative inline-flex size-2 rounded-full bg-primary-ink"></span>
          </span>
          Done-for-you retention for independent restaurants
        </Badge>
      </div>

      <h1
        use:reveal={80}
        class="font-display text-[clamp(2.75rem,7vw,4.9rem)] leading-[1.02] font-semibold tracking-tight text-balance"
      >
        Turn first-time guests into
        <em class="text-primary-ink italic">regulars</em>.
      </h1>

      <p
        use:reveal={160}
        class="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground"
      >
        CustomersFly captures your guests at the table, gives them a reason to order again, and
        shows you exactly what it earned — signups, clicks on your ordering links, and reviews. No
        apps to install, no ads to buy, no agency retainer.
      </p>

      <div use:reveal={240} class="flex flex-wrap items-center gap-3">
        <Button
          href="/demo"
          class="h-12 rounded-full px-6 text-base shadow-lg shadow-primary/25 transition-shadow hover:shadow-xl hover:shadow-primary/30"
        >
          Try the live demo
          <ArrowRightIcon />
        </Button>
        <Button
          href="#how-it-works"
          variant="ghost"
          class="h-12 rounded-full px-5 text-base text-muted-foreground"
        >
          See how it works
          <ArrowDownIcon />
        </Button>
      </div>

      <p use:reveal={320} class="text-sm text-muted-foreground/80">
        Self-guided &middot; about 3 minutes &middot; you play guest and owner
      </p>
    </div>

    <!-- floating product vignette -->
    <div
      use:reveal={200}
      class="relative mx-auto h-104 w-full max-w-md select-none sm:h-120"
      aria-hidden="true"
    >
      <!-- dashed flight path -->
      <svg class="absolute inset-0 size-full text-border" viewBox="0 0 400 480" fill="none">
        <path
          d="M 320 88 C 180 120 120 200 208 296 C 268 362 220 404 120 420"
          stroke="currentColor"
          stroke-width="2"
          stroke-dasharray="3 8"
          stroke-linecap="round"
        />
      </svg>

      <!-- signup card -->
      <div
        class="absolute top-0 left-0 w-60 animate-float-slow rounded-2xl border bg-card p-4 shadow-xl shadow-foreground/8 [--float-rotate:-3deg]"
      >
        <div class="flex items-center gap-2.5">
          <div
            class="flex size-9 items-center justify-center rounded-full bg-primary/15 font-display text-sm font-bold text-primary-ink"
            aria-hidden="true"
          >
            T
          </div>
          <div>
            <p class="text-sm font-semibold">Trattoria Sole</p>
            <p class="text-xs text-muted-foreground">VIP Club signup</p>
          </div>
        </div>
        <div class="mt-3.5 flex flex-col gap-2">
          <div class="h-8 rounded-lg bg-muted px-2.5 pt-2 text-[0.65rem] text-muted-foreground">
            Sofia
          </div>
          <div class="h-8 rounded-lg bg-muted px-2.5 pt-2 text-[0.65rem] text-muted-foreground">
            sofia@example.com
          </div>
          <div
            class="mt-1 flex h-8 items-center justify-center rounded-lg bg-primary text-xs font-medium text-primary-foreground"
          >
            Join the club
          </div>
        </div>
      </div>

      <!-- offer / email card -->
      <div
        class="absolute top-[36%] right-0 w-64 animate-float rounded-2xl border bg-card p-4 shadow-xl shadow-foreground/8 [--float-rotate:2.5deg]"
      >
        <div class="flex items-center gap-2 text-xs text-muted-foreground">
          <MailIcon class="size-3.5 text-primary-ink" />
          Welcome to the family, Sofia
        </div>
        <p class="mt-2.5 text-sm font-semibold">Your gift: free tiramisu on your next order</p>
        <div
          class="mt-3 flex items-center gap-3 rounded-xl border border-dashed border-primary-ink/35 bg-primary/10 p-2.5"
        >
          <FakeQr class="size-14 shrink-0 text-foreground" />
          <div>
            <p class="text-xs font-semibold">Order &amp; claim your gift &rarr;</p>
            <p class="mt-0.5 text-[0.65rem] text-muted-foreground">
              Use code <span class="font-mono font-semibold tracking-wider">TIRAMISU</span> at
              checkout
            </p>
          </div>
        </div>
      </div>

      <!-- click toast -->
      <div
        class="absolute bottom-16 left-2 flex animate-float items-center gap-2.5 rounded-full border bg-card py-2 pr-4 pl-2.5 shadow-lg shadow-foreground/8 [--float-rotate:-1.5deg]"
        style="animation-delay: -3s"
      >
        <CircleCheckIcon class="size-5 text-primary-ink" />
        <div>
          <p class="text-xs font-semibold">Ordering link used</p>
          <p class="text-[0.65rem] text-muted-foreground">Sofia &middot; code TIRAMISU at checkout</p>
        </div>
      </div>

      <!-- dashboard stat chip -->
      <div
        class="absolute right-6 bottom-0 flex animate-float-slow items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-xl shadow-foreground/8 [--float-rotate:1.5deg]"
        style="animation-delay: -5s"
      >
        <div
          class="flex size-9 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          <TrendingUpIcon class="size-4" />
        </div>
        <div>
          <p class="text-lg leading-none font-semibold">+128</p>
          <p class="mt-1 text-[0.65rem] text-muted-foreground">new VIPs this month</p>
        </div>
      </div>
    </div>
  </div>

  <!-- marquee -->
  <div class="relative border-y bg-card/60 py-3.5" aria-hidden="true">
    <div
      class="flex overflow-hidden mask-[linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]"
    >
      <div class="flex w-max shrink-0 animate-marquee">
        {#each [0, 1] as copy (copy)}
          <div class="flex shrink-0 items-center">
            {#each marqueeItems as item (item)}
              <span
                class="px-5 text-sm font-medium tracking-wide whitespace-nowrap text-muted-foreground"
              >
                {item}
              </span>
              <span class="text-primary-ink/50">&#10022;</span>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  </div>
</section>
