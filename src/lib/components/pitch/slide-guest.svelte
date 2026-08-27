<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import MailIcon from '@lucide/svelte/icons/mail';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import FakeQr from '$lib/components/landing/fake-qr.svelte';
</script>

<div class="mx-auto grid w-full max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16">
  <div class="max-w-xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      What your guests see
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      A gift, not a newsletter.
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      The moment a guest joins, a welcome gift is in their inbox — free tiramisu, an appetizer,
      whatever you choose. Single-use code, QR for the table, valid 30 days.
    </p>
    <ul use:reveal={240} class="mt-8 flex flex-col gap-3 text-muted-foreground">
      <li class="flex items-center gap-3">
        <span class="size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        Branded to your restaurant, sent instantly
      </li>
      <li class="flex items-center gap-3">
        <span class="size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        One code, one use — enforced automatically
      </li>
      <li class="flex items-center gap-3">
        <span class="size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
        A gentle reminder four days later if it goes unused
      </li>
    </ul>
  </div>

  <!-- floating guest-journey vignette -->
  <div
    use:reveal={200}
    class="relative mx-auto hidden h-100 w-full max-w-md select-none sm:block"
    aria-hidden="true"
  >
    <!-- signup card -->
    <div
      class="absolute top-0 left-0 w-56 animate-float-slow rounded-2xl border bg-card p-4 shadow-xl shadow-foreground/8 [--float-rotate:-3deg]"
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
        <div
          class="mt-1 flex h-8 items-center justify-center rounded-lg bg-primary text-xs font-medium text-primary-foreground"
        >
          Join the club
        </div>
      </div>
    </div>

    <!-- offer / email card -->
    <div
      class="absolute top-[30%] right-0 w-64 animate-float rounded-2xl border bg-card p-4 shadow-xl shadow-foreground/8 [--float-rotate:2.5deg]"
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
      class="absolute bottom-4 left-6 flex animate-float items-center gap-2.5 rounded-full border bg-card py-2 pr-4 pl-2.5 shadow-lg shadow-foreground/8 [--float-rotate:-1.5deg]"
      style="animation-delay: -3s"
    >
      <CircleCheckIcon class="size-5 text-primary-ink" />
      <div>
        <p class="text-xs font-semibold">Ordering link used</p>
        <p class="text-[0.65rem] text-muted-foreground">Sofia &middot; code TIRAMISU at checkout</p>
      </div>
    </div>
  </div>
</div>
