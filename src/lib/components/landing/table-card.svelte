<script lang="ts">
  import FakeQr from '$lib/components/landing/fake-qr.svelte';

  interface Props {
    class?: string;
    /** The restaurant's ink. A literal value: this object is printed, not themed. */
    ink?: string;
    name?: string;
    offer?: string;
  }

  let {
    class: className,
    ink = 'oklch(0.52 0.13 38)',
    name = 'Trattoria Sole',
    offer = 'A dessert on us, next visit.'
  }: Props = $props();

  const STOCK = 'oklch(0.985 0.012 85)';
</script>

<!--
  The printed table card: the guest's first contact with the system and the one
  part of it CustomersFly hands over as an object.

  Pinned to the cream stock in both themes, for the same reason
  `signup-preview.svelte` is: a piece of card stock does not repaint itself when
  the reader flips the site to dark. Every colour here is a literal value rather
  than a token. On the guest's side the restaurant's ink is the lamp, so the lit
  block at the top is theirs and our amber appears nowhere on it. Our mark is the
  caption at the foot and nothing more.
-->
<div
  class={[
    'flex w-[18.75rem] flex-col gap-3.5 rounded-[1.75rem] p-6',
    className
  ]}
  style="background: {STOCK}; color: oklch(0.26 0.02 50); box-shadow: 0 2px 0 oklch(0.8 0.01 80)"
  aria-hidden="true"
>
  <div
    class="flex flex-col gap-2.5 rounded-[1.25rem] px-5 py-5.5"
    style="background: {ink}; color: {STOCK}"
  >
    <div class="flex items-center gap-2.5">
      <span
        class="grid size-8 place-items-center rounded-full font-display text-[1.0625rem]"
        style="background: {STOCK}; color: {ink}"
      >
        {name.charAt(0)}
      </span>
      <p class="font-display text-[1.0625rem]">{name}</p>
    </div>
    <p class="font-display text-[1.75rem] leading-[0.95] text-balance">{offer}</p>
  </div>

  <!-- `fake-qr` paints in `currentColor`, so the ink is set on the wrapper. -->
  <div class="flex justify-center py-1.5" style="color: oklch(0.2 0.02 50)">
    <FakeQr class="size-40" />
  </div>

  <p class="text-[0.78125rem] leading-[1.45]" style="color: oklch(0.45 0.03 50)">
    Scan, give a name and an email, and the offer is in your inbox before the bill. Twenty seconds.
  </p>

  <p
    class="text-[0.625rem] tracking-[0.16em] uppercase"
    style="color: oklch(0.5 0.03 50)"
  >
    Powered by CustomersFly
  </p>
</div>
