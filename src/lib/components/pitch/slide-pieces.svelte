<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import FakeQr from '$lib/components/landing/fake-qr.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null }: SlideProps = $props();

  const who = $derived(prospect ?? GENERIC);
</script>

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="max-w-2xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      The pieces
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      Small, simple, everywhere.
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      One offer, one code, four shapes. A guest scans, tells us where to send it, and the gift is
      in their inbox and on their phone before the pizza is boxed. We design and print them.
    </p>
  </div>

  <!-- print mocks: decorative, the copy above says what they are -->
  <div
    use:reveal={240}
    class="mt-12 grid items-end gap-6 sm:grid-cols-2 lg:grid-cols-4"
    aria-hidden="true"
  >
    <!-- window cling: portrait, the biggest code -->
    <div
      class="flex animate-float-slow flex-col items-center rounded-2xl border bg-card p-5 text-center shadow-xl shadow-foreground/8 [--float-rotate:-1.5deg]"
    >
      <p class="text-[0.65rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
        {who.name}
      </p>
      <p class="mt-3 font-display text-2xl leading-tight font-semibold tracking-tight text-balance">
        {who.offer.headline}
      </p>
      <div class="mt-4 rounded-xl bg-white p-3 shadow-inner">
        <FakeQr class="size-28 text-[#0c0a09]" />
      </div>
      <p class="mt-3 text-xs font-medium">Scan this code with your phone camera</p>
      <p class="mt-1 text-[0.65rem] leading-snug text-muted-foreground">{who.offer.sub}</p>
      <p class="mt-3 text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase">
        Window cling
      </p>
    </div>

    <!-- box sticker: square, the least copy -->
    <div class="flex flex-col items-center">
      <div
        class="flex aspect-square w-44 flex-col items-center justify-center rounded-[2rem] border-4 border-primary bg-card p-4 text-center shadow-xl shadow-foreground/8"
      >
        <p class="text-[0.6rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          {who.shortName}
        </p>
        <p class="mt-1 font-display text-base leading-tight font-semibold text-balance">
          Buy one, get one free
        </p>
        <div class="mt-2 rounded-lg bg-white p-1.5">
          <FakeQr class="size-14 text-[#0c0a09]" />
        </div>
        <p class="mt-1.5 text-[0.6rem] font-medium">scan</p>
      </div>
      <p class="mt-3 text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase">
        Box sticker
      </p>
    </div>

    <!-- tray card: landscape -->
    <div class="flex flex-col items-center">
      <div
        class="flex w-full animate-float items-center gap-4 rounded-2xl border bg-card p-4 shadow-xl shadow-foreground/8 [--float-rotate:1.5deg]"
      >
        <div class="min-w-0 flex-1">
          <p class="text-[0.6rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
            {who.shortName}
          </p>
          <p class="mt-1 font-display text-lg leading-tight font-semibold text-balance">
            Liked lunch?
          </p>
          <p class="mt-1 text-xs leading-snug">{who.offer.headline} on your first visit.</p>
          <p class="mt-1.5 text-[0.6rem] text-muted-foreground">Scan this code</p>
        </div>
        <div class="shrink-0 rounded-lg bg-white p-1.5">
          <FakeQr class="size-16 text-[#0c0a09]" />
        </div>
      </div>
      <p class="mt-3 text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase">
        Tray card
      </p>
    </div>

    <!-- table tent: a fold suggested by the thick top edge -->
    <div class="flex flex-col items-center">
      <div
        class="w-full rounded-b-2xl rounded-t-md border border-t-[10px] border-t-primary bg-card p-4 shadow-xl shadow-foreground/8"
      >
        <div class="flex items-center gap-3">
          <div class="shrink-0 rounded-lg bg-white p-1.5">
            <FakeQr class="size-14 text-[#0c0a09]" />
          </div>
          <div class="min-w-0">
            <p class="font-display text-base leading-tight font-semibold text-balance">
              Before you leave
            </p>
            <p class="mt-1 text-xs leading-snug">{who.offer.headline} — next visit.</p>
            <p class="mt-1 text-[0.6rem] text-muted-foreground">Scan this code · {who.shortName}</p>
          </div>
        </div>
      </div>
      <p class="mt-3 text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase">
        Table tent
      </p>
    </div>
  </div>
</div>
