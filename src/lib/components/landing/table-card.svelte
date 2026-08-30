<script lang="ts">
  import FakeQr from '$lib/components/landing/fake-qr.svelte';

  interface Props {
    class?: string;
  }

  let { class: className }: Props = $props();
</script>

<!--
  The printed table card, which is the guest's first contact with the whole
  system and the one part of it CustomersFly hands over as an object.

  Pinned to the guest cream in both themes, for the same reason
  `signup-preview.svelte` is: this is a piece of card stock on a table, and a
  piece of card stock does not repaint itself when the reader flips the site to
  dark. Every colour here is therefore a literal value rather than a token —
  intentionally the only place on the marketing site that opts out of theming.
-->
<div
  class={[
    'relative flex w-64 flex-col rounded-[1.25rem] p-6 shadow-2xl shadow-black/20 ring-1 ring-black/10',
    className
  ]}
  style="background: oklch(0.985 0.012 85); color: oklch(0.26 0.02 50)"
  aria-hidden="true"
>
  <div class="flex items-center gap-2.5">
    <div
      class="flex size-8 items-center justify-center rounded-full font-display text-sm font-bold"
      style="background: oklch(0.9 0.06 80); color: oklch(0.5 0.13 62)"
    >
      T
    </div>
    <p class="font-display text-[0.95rem] leading-tight font-semibold">Trattoria Sole</p>
  </div>

  <div class="mt-4 h-px" style="background: oklch(0.87 0.02 76)"></div>

  <p class="mt-4 text-[0.6rem] font-semibold tracking-[0.22em] uppercase opacity-60">
    Join the VIP club
  </p>

  <div class="mt-3 flex justify-center rounded-xl bg-white p-3 shadow-inner">
    <FakeQr class="size-24" />
  </div>

  <p class="mt-4 font-display text-[1.05rem] leading-snug font-semibold text-balance">
    Scan for a complimentary dessert on your next order.
  </p>
  <p class="mt-1.5 text-[0.65rem] leading-relaxed opacity-60">
    Name, email, phone. Twenty seconds. Your offer arrives before the check does.
  </p>

  <div class="mt-4 h-px" style="background: oklch(0.87 0.02 76)"></div>
  <p class="mt-2.5 text-[0.55rem] tracking-[0.15em] uppercase opacity-45">
    Powered by CustomersFly
  </p>
</div>
