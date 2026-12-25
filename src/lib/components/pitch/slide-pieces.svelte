<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import { brand } from '#lib/brand.js';
  import { monogramLetter } from '#lib/monogram.js';
  import DeckQr from './deck-qr.svelte';
  import SlideShell from './slide-shell.svelte';
  import { PLACEMENTS, SAMPLE } from './sample.js';

  let { index }: { index: number } = $props();

  /**
   * Card stock, so literal values like every printed object: cream stock, the restaurant's
   * ink, charcoal text and a hairline rule. A card on a table does not repaint with the deck.
   */
  const STOCK = 'oklch(0.985 0.012 85)';
  const INK = 'oklch(0.52 0.13 68)';
  const INK_SOFT = 'oklch(0.9 0.06 80)';
  const TEXT = 'oklch(0.26 0.02 50)';
  const RULE = 'oklch(0.87 0.02 76)';
  const paper = `background:${STOCK};color:${TEXT}`;

  const { name, offer } = SAMPLE;
  const initial = monogramLetter(name);

  // One shape per placement the restaurant controls, in the placements slide's order.
  const SHAPES = [
    { shape: 'poster', label: 'Window poster' },
    { shape: 'card', label: 'Counter card' },
    { shape: 'sticker', label: 'Box sticker' },
    { shape: 'tray', label: 'Tray card' },
    { shape: 'tent', label: 'Table tent' },
  ] as const;
  const pieces = PLACEMENTS.filter((placement) => placement.group === 'yours').map(
    (placement, i) => {
      const { shape, label } = SHAPES[i];
      const squash = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '');
      // Shape, then location, unless the location already names the shape.
      const caption = squash(placement.place).includes(squash(label))
        ? label
        : `${label} · ${placement.place}`;
      return { shape, caption, hook: placement.hook ?? 'First time here?' };
    },
  );
</script>

<!-- The masthead every piece opens with: the ink disc and the restaurant's name. -->
{#snippet masthead(size: 'lg' | 'sm')}
  <div class={['flex items-center', size === 'lg' ? 'gap-2.5' : 'gap-2']}>
    <span
      class={[
        'flex shrink-0 items-center justify-center rounded-full font-display',
        size === 'lg' ? 'size-8 text-sm' : 'size-5 text-[0.6rem]',
      ]}
      style="background:{INK_SOFT};color:{INK}"
    >
      {initial}
    </span>
    <p class={['font-bold', size === 'lg' ? 'text-[0.95rem]' : 'text-[0.7rem]']}>{name}</p>
  </div>
{/snippet}

<!-- The QR block every piece shares: a white square, corner marks, "scan me". -->
{#snippet scan(size: string)}
  <div class="flex flex-col items-center">
    <div class="relative rounded-md bg-white p-[6%]">
      <DeckQr class={size} />
      <span
        class="absolute top-0 left-0 size-2 border-t-2 border-l-2"
        style:border-color={INK}
      ></span>
      <span
        class="absolute top-0 right-0 size-2 border-t-2 border-r-2"
        style:border-color={INK}
      ></span>
      <span
        class="absolute bottom-0 left-0 size-2 border-b-2 border-l-2"
        style:border-color={INK}
      ></span>
      <span
        class="absolute right-0 bottom-0 size-2 border-r-2 border-b-2"
        style:border-color={INK}
      ></span>
    </div>
    <p class="mt-1.5 text-[0.55rem] font-bold tracking-[0.22em] uppercase" style:color={INK}>
      Scan me
    </p>
  </div>
{/snippet}

<SlideShell eyebrow="The pieces" {index}>
  {#snippet title()}
    Small, simple, everywhere.
  {/snippet}
  {#snippet lede()}
    One offer, one code, five shapes, printed in your colours. A guest scans, tells us where to send
    it, and the gift is in their inbox and on their phone before the pizza is boxed.
  {/snippet}

  <!-- Print mocks: decorative, the copy above says what they are. -->
  <div
    {@attach reveal(240)}
    class="grid grid-cols-2 items-start gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-[1.1fr_1fr_1fr] lg:gap-x-10"
    aria-hidden="true"
  >
    {#each pieces as { shape, caption, hook } (shape)}
      <figure
        class={[
          'flex flex-col items-center',
          shape === 'poster' && 'col-span-2 row-span-2 sm:col-span-1 lg:row-span-2',
        ]}
      >
        {#if shape === 'poster'}
          <!-- Window poster: portrait, the biggest code, the full fine print. -->
          <div
            class="flex w-full max-w-64 flex-col rounded-3xl p-4 shadow-xl ring-1 shadow-black/15 ring-black/10"
            style={paper}
          >
            {@render masthead('lg')}
            <div class="mt-3 h-px" style:background={RULE}></div>
            <p class="mt-3 text-[0.6rem] font-bold tracking-[0.22em] uppercase" style:color={INK}>
              {hook}
            </p>
            <p class="mt-1.5 font-display text-[1.35rem] leading-[0.95] text-balance">{offer}</p>
            <div class="mt-3 flex justify-center">{@render scan('size-20')}</div>
            <p class="mt-2.5 text-[0.6rem] leading-snug opacity-70">
              Point your camera at the code · join the VIP club · one per guest
            </p>
            <div class="mt-3 h-px" style:background={RULE}></div>
            <p class="mt-2 text-[0.55rem] tracking-[0.15em] uppercase opacity-70">
              Powered by {brand.name}
            </p>
          </div>
        {:else if shape === 'card'}
          <!-- Counter card: a stand-up card beside the register, edged in the ink. -->
          <div
            class="w-full max-w-44 rounded-xl border-2 p-3.5 text-center shadow-lg shadow-black/15"
            style="{paper};border-color:{INK}"
          >
            <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase" style:color={INK}>
              {name}
            </p>
            <p class="mt-1.5 text-[0.6rem] font-bold">{hook}</p>
            <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
            <div class="mt-2.5 flex justify-center">{@render scan('size-14')}</div>
            <p class="mt-2 text-[0.5rem] opacity-70">One per guest · never expires</p>
          </div>
        {:else if shape === 'sticker'}
          <!-- Box sticker: a round label on the lid, the least copy. -->
          <div
            class="relative flex aspect-square w-full max-w-40 rotate-[-6deg] flex-col items-center justify-center rounded-full p-4 text-center shadow-lg shadow-black/20"
            style="background:{INK};color:{STOCK}"
          >
            <div
              class="absolute inset-1.5 rounded-full border-2 border-dashed opacity-60"
              style:border-color={STOCK}
            ></div>
            <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{name}</p>
            <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">
              Buy one, get one free
            </p>
            <div class="mt-1.5 rounded-sm bg-white p-1">
              <DeckQr class="size-10" />
            </div>
            <p class="mt-1 text-[0.5rem] font-bold tracking-[0.2em] uppercase">Scan me</p>
          </div>
        {:else if shape === 'tray'}
          <!-- Tray card: landscape, lands in front of a table of coworkers. -->
          <div
            class="flex w-full max-w-56 items-center gap-3 rounded-xl p-3.5 shadow-lg ring-1 shadow-black/15 ring-black/10"
            style={paper}
          >
            <div class="min-w-0 flex-1">
              {@render masthead('sm')}
              <p class="mt-2 text-[0.6rem] font-bold" style:color={INK}>{hook}</p>
              <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
              <p class="mt-2 text-[0.5rem] opacity-70">On your first visit · scan to claim</p>
            </div>
            <div class="shrink-0">{@render scan('size-12')}</div>
          </div>
        {:else}
          <!-- Table tent: two faces, folded at the top. -->
          <div class="w-full max-w-48 perspective-[600px]">
            <div
              class="origin-bottom rotate-x-38 rounded-t-lg px-3 py-1.5 text-center"
              style="background:{INK};color:{STOCK}"
            >
              <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{name}</p>
            </div>
            <div
              class="flex items-center gap-3 rounded-b-xl p-3.5 shadow-lg ring-1 shadow-black/20 ring-black/10"
              style={paper}
            >
              <div class="shrink-0">{@render scan('size-12')}</div>
              <div class="min-w-0">
                <p class="text-[0.6rem] font-bold" style:color={INK}>{hook}</p>
                <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
                <p class="mt-2 text-[0.5rem] opacity-70">Scan to join · gift by text and email</p>
              </div>
            </div>
          </div>
        {/if}
        <figcaption
          class="mt-2.5 text-center text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {caption}
        </figcaption>
      </figure>
    {/each}
  </div>
</SlideShell>
