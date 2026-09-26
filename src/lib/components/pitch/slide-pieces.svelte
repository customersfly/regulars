<script lang="ts">
  import { signupUrl } from '$lib/guest-links';
  import { renderSVG } from 'uqr';
  import { reveal } from '$lib/actions/reveal';
  import { SITE_URL } from '$lib/constants';
  import { monogramLetter } from '$lib/monogram';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC, GENERIC_PLACEMENTS, type Placement } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();

  const who = $derived(prospect ?? GENERIC);
  const offer = $derived(who.offer.headline);

  /**
   * These five are card stock, so they carry literal values like every other
   * printed object (`signup-preview.svelte`, `sign-in-art.svelte`): cream stock,
   * the restaurant's ink, charcoal text and a hairline rule. A piece of card on
   * a table does not repaint itself when the deck changes ground.
   */
  const STOCK = 'oklch(0.985 0.012 85)';
  const INK = 'oklch(0.52 0.13 68)';
  const INK_SOFT = 'oklch(0.9 0.06 80)';
  const TEXT = 'oklch(0.26 0.02 50)';
  const RULE = 'oklch(0.87 0.02 76)';
  const paper = `background:${STOCK};color:${TEXT}`;

  // One piece per placement the restaurant controls, in the placements slide's
  // order. Five shapes; a sixth placement has nowhere to go.
  const SHAPES = ['poster', 'card', 'sticker', 'tray', 'tent'] as const;
  const LABELS: Record<(typeof SHAPES)[number], string> = {
    poster: 'Window poster',
    card: 'Counter card',
    sticker: 'Box sticker',
    tray: 'Tray card',
    tent: 'Table tent'
  };
  const pieces = $derived(
    (prospect?.placements ?? GENERIC_PLACEMENTS)
      .filter((p) => p.group === 'yours')
      .slice(0, SHAPES.length)
      .map((p, i) => ({ shape: SHAPES[i], placement: p }))
  );
  const hookOf = (p: Placement) => p.hook ?? 'First time here?';
  const initial = $derived(monogramLetter(who.shortName));

  // Shape, then location, unless the location already names the shape
  // ("Box sticker · Delivery bag / box sticker").
  const captionFor = (shape: (typeof SHAPES)[number], place: string) => {
    const label = LABELS[shape];
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');
    return norm(place).includes(norm(label)) ? label : `${label} · ${place}`;
  };

  // The codes are real: same renderer as `$lib/server/qr.ts`, which a client
  // component cannot import. Safe to {@html}: the URL is built from a slug the
  // profile file fixes, never user input.
  const qr = $derived(
    renderSVG(signupUrl(SITE_URL, who.restaurantSlug), {
      border: 0,
      blackColor: '#1c1917',
      whiteColor: '#ffffff'
    })
  );
</script>

<!-- The masthead every piece opens with: the ink disc and the restaurant's name. -->
{#snippet masthead(size: 'lg' | 'sm')}
  <div class={['flex items-center', size === 'lg' ? 'gap-2.5' : 'gap-2']}>
    <span
      class={[
        'flex shrink-0 items-center justify-center rounded-full font-display',
        size === 'lg' ? 'size-8 text-sm' : 'size-5 text-[0.6rem]'
      ]}
      style="background:{INK_SOFT};color:{INK}"
    >
      {initial}
    </span>
    <p class={['font-bold', size === 'lg' ? 'text-[0.95rem]' : 'text-[0.7rem]']}>{who.name}</p>
  </div>
{/snippet}

<!-- The QR block every piece shares: a white square, corner marks, "scan me". -->
{#snippet scan(size: string, caption = 'Scan me')}
  <div class="flex flex-col items-center">
    <div class="relative rounded-md bg-white p-[6%]">
      <div class="{size} [&_svg]:size-full">{@html qr}</div>
      <span class="absolute top-0 left-0 size-2 border-t-2 border-l-2" style="border-color:{INK}"
      ></span>
      <span class="absolute top-0 right-0 size-2 border-t-2 border-r-2" style="border-color:{INK}"
      ></span>
      <span class="absolute bottom-0 left-0 size-2 border-b-2 border-l-2" style="border-color:{INK}"
      ></span>
      <span
        class="absolute right-0 bottom-0 size-2 border-r-2 border-b-2"
        style="border-color:{INK}"
      ></span>
    </div>
    <p class="mt-1.5 text-[0.55rem] font-bold tracking-[0.22em] uppercase" style="color:{INK}">
      {caption}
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

  <!-- print mocks: decorative, the copy above says what they are -->
  <div
    use:reveal={240}
    class="grid grid-cols-2 items-start gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-[1.1fr_1fr_1fr] lg:gap-x-10"
    aria-hidden="true"
  >
    {#each pieces as { shape, placement } (shape)}
      <figure
        class={[
          'flex flex-col items-center',
          shape === 'poster' && 'col-span-2 row-span-2 sm:col-span-1 lg:row-span-2'
        ]}
      >
        {#if shape === 'poster'}
          <!-- window poster: portrait, the biggest code, the full fine print -->
          <div
            class="flex w-full max-w-64 flex-col rounded-[1.25rem] p-4 shadow-xl ring-1 shadow-black/15 ring-black/10"
            style={paper}
          >
            {@render masthead('lg')}
            <div class="mt-3 h-px" style="background:{RULE}"></div>
            <p class="mt-3 text-[0.6rem] font-bold tracking-[0.22em] uppercase" style="color:{INK}">
              {hookOf(placement)}
            </p>
            <p class="mt-1.5 font-display text-[1.35rem] leading-[0.95] text-balance">{offer}</p>
            <div class="mt-3 flex justify-center">{@render scan('size-20')}</div>
            <p class="mt-2.5 text-[0.6rem] leading-snug opacity-70">
              Point your camera at the code · join the VIP club · one per guest
            </p>
            <div class="mt-3 h-px" style="background:{RULE}"></div>
            <p class="mt-2 text-[0.55rem] tracking-[0.15em] uppercase opacity-45">
              Powered by CustomersFly
            </p>
          </div>
        {:else if shape === 'card'}
          <!-- counter card: a stand-up card beside the register, edged in the ink -->
          <div
            class="w-full max-w-44 rounded-[1rem] border-2 p-3.5 text-center shadow-lg shadow-black/15"
            style="{paper};border-color:{INK}"
          >
            <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase" style="color:{INK}">
              {who.shortName}
            </p>
            <p class="mt-1.5 text-[0.6rem] font-bold">{hookOf(placement)}</p>
            <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
            <div class="mt-2.5 flex justify-center">{@render scan('size-14')}</div>
            <p class="mt-2 text-[0.5rem] opacity-70">One per guest · never expires</p>
          </div>
        {:else if shape === 'sticker'}
          <!-- box sticker: a round label on the lid, the least copy -->
          <div
            class="relative flex aspect-square w-full max-w-40 [transform:rotate(-6deg)] flex-col items-center justify-center rounded-full p-4 text-center shadow-lg shadow-black/20"
            style="background:{INK};color:{STOCK}"
          >
            <div
              class="absolute inset-1.5 rounded-full border-2 border-dashed"
              style="border-color:{STOCK};opacity:0.6"
            ></div>
            <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{who.shortName}</p>
            <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">
              Buy one, get one free
            </p>
            <div class="mt-1.5 rounded-sm bg-white p-1">
              <div class="size-10 [&_svg]:size-full">{@html qr}</div>
            </div>
            <p class="mt-1 text-[0.5rem] font-bold tracking-[0.2em] uppercase">Scan me</p>
          </div>
        {:else if shape === 'tray'}
          <!-- tray card: landscape, lands in front of a table of coworkers -->
          <div
            class="flex w-full max-w-56 items-center gap-3 rounded-[1rem] p-3.5 shadow-lg ring-1 shadow-black/15 ring-black/10"
            style={paper}
          >
            <div class="min-w-0 flex-1">
              {@render masthead('sm')}
              <p class="mt-2 text-[0.6rem] font-bold" style="color:{INK}">{hookOf(placement)}</p>
              <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
              <p class="mt-2 text-[0.5rem] opacity-70">On your first visit · scan to claim</p>
            </div>
            <div class="shrink-0">{@render scan('size-12')}</div>
          </div>
        {:else}
          <!-- table tent: two faces, folded at the top -->
          <div class="w-full max-w-48 [perspective:600px]">
            <div
              class="origin-bottom [transform:rotateX(38deg)] rounded-t-[0.5rem] px-3 py-1.5 text-center"
              style="background:{INK};color:{STOCK}"
            >
              <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{who.shortName}</p>
            </div>
            <div
              class="flex items-center gap-3 rounded-b-[1rem] p-3.5 shadow-lg ring-1 shadow-black/20 ring-black/10"
              style={paper}
            >
              <div class="shrink-0">{@render scan('size-12')}</div>
              <div class="min-w-0">
                <p class="text-[0.6rem] font-bold" style="color:{INK}">{hookOf(placement)}</p>
                <p class="mt-1 font-display text-[0.95rem] leading-[0.95] text-balance">{offer}</p>
                <p class="mt-2 text-[0.5rem] opacity-70">Scan to join · gift by text &amp; email</p>
              </div>
            </div>
          </div>
        {/if}
        <figcaption
          class="mt-2.5 text-center text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {captionFor(shape, placement.place)}
        </figcaption>
      </figure>
    {/each}
  </div>
</SlideShell>
