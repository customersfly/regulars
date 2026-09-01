<script lang="ts">
  import { renderSVG } from 'uqr';
  import { reveal } from '$lib/actions/reveal';
  import { SITE_URL } from '$lib/constants';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC, GENERIC_PLACEMENTS, type Placement } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();

  const who = $derived(prospect ?? GENERIC);
  const offer = $derived(who.offer.headline);

  // One piece per placement the restaurant controls, in the placements
  // slide's order, so the hook printed on each piece is the one the owner just
  // read next to its location. Five shapes; a sixth placement has nowhere to go.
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
      .map((p, i) => ({ shape: SHAPES[i], placement: p as Placement }))
  );
  const hookOf = (p: Placement) => p.hook ?? 'First time here?';

  /**
   * The caption names the shape, then where it goes — unless the placement is
   * already saying the same thing in other words ("Box sticker · Delivery bag /
   * box sticker"). Compared loosely for that reason: the two strings are a
   * label and a location, and they overlap more often than they match.
   */
  const captionFor = (shape: (typeof SHAPES)[number], place: string) => {
    const label = LABELS[shape];
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');
    return norm(place).includes(norm(label)) ? label : `${label} · ${place}`;
  };

  // The codes are real. Same renderer and colours as the app's own QR codes
  // (`$lib/server/qr.ts`, which a client component cannot import), pointed at
  // the restaurant's signup page — so an owner can scan the slide and land on
  // their own VIP page. Safe to {@html}: uqr's SVG from a URL we built from a
  // slug the profile file fixes, never user input.
  const qr = $derived(
    renderSVG(`${SITE_URL}/${who.restaurantSlug}/vip`, {
      border: 0,
      blackColor: '#0c0a09',
      whiteColor: '#ffffff'
    })
  );
</script>

<!-- A pizza, drawn once: crust, sauce, cheese, pepperoni, the cut lines. -->
{#snippet pizza(cls: string)}
  <svg viewBox="0 0 100 100" class={cls} aria-hidden="true">
    <circle cx="50" cy="50" r="48" fill="#d9a25f" />
    <circle cx="50" cy="50" r="41" fill="#c8322b" />
    <circle cx="50" cy="50" r="38" fill="#f2c94c" />
    <g fill="#b0271f">
      <circle cx="35" cy="34" r="6" />
      <circle cx="62" cy="30" r="6" />
      <circle cx="70" cy="56" r="6" />
      <circle cx="48" cy="62" r="6" />
      <circle cx="30" cy="60" r="6" />
      <circle cx="56" cy="46" r="5" />
    </g>
    <g fill="#2f6b3a">
      <ellipse cx="44" cy="26" rx="4" ry="2.2" transform="rotate(-30 44 26)" />
      <ellipse cx="68" cy="44" rx="4" ry="2.2" transform="rotate(20 68 44)" />
      <ellipse cx="38" cy="48" rx="4" ry="2.2" transform="rotate(60 38 48)" />
      <ellipse cx="60" cy="70" rx="4" ry="2.2" transform="rotate(-10 60 70)" />
    </g>
    <g stroke="#d9a25f" stroke-width="1.6" stroke-linecap="round">
      <line x1="50" y1="9" x2="50" y2="91" />
      <line x1="9" y1="50" x2="91" y2="50" />
      <line x1="21" y1="21" x2="79" y2="79" />
      <line x1="79" y1="21" x2="21" y2="79" />
    </g>
  </svg>
{/snippet}

<!-- The QR block every piece shares: a white square, corner marks, "scan me". -->
{#snippet scan(size: string, caption = 'Scan me')}
  <div class="flex flex-col items-center">
    <div class="relative rounded-sm bg-white p-[6%]">
      <div class="{size} [&_svg]:size-full">{@html qr}</div>
      <span class="absolute top-0 left-0 size-2 border-t-2 border-l-2 border-[#c8322b]"></span>
      <span class="absolute top-0 right-0 size-2 border-t-2 border-r-2 border-[#c8322b]"></span>
      <span class="absolute bottom-0 left-0 size-2 border-b-2 border-l-2 border-[#c8322b]"></span>
      <span class="absolute right-0 bottom-0 size-2 border-r-2 border-b-2 border-[#c8322b]"></span>
    </div>
    <p class="mt-1 text-[0.55rem] font-bold tracking-[0.22em] text-[#c8322b] uppercase">
      {caption}
    </p>
  </div>
{/snippet}

<SlideShell eyebrow="The pieces" {index}>
  {#snippet title()}
    Small, simple, everywhere.
  {/snippet}
  {#snippet lede()}
    One offer, one code, five shapes — printed in your colours. A guest scans, tells us where to
    send it, and the gift is in their inbox and on their phone before the pizza is boxed.
  {/snippet}

  <!-- print mocks: decorative, the copy above says what they are -->
  <div
    use:reveal={240}
    class="grid grid-cols-2 items-start gap-x-6 gap-y-6 text-[#1f1a17] sm:grid-cols-3 lg:grid-cols-[1.1fr_1fr_1fr] lg:gap-x-10"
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
          <!-- window poster: portrait, gingham band, the biggest code -->
          <div
            class="flex w-full max-w-64 flex-col overflow-hidden rounded-[3px] bg-[#f7efdf] shadow-2xl ring-1 shadow-black/25 ring-black/10"
          >
            <div
              class="h-3 w-full bg-[repeating-linear-gradient(90deg,#c8322b_0_10px,#f7efdf_10px_20px)]"
            ></div>
            <div class="flex flex-col items-center px-5 pt-4 pb-5 text-center">
              <p class="text-[0.6rem] font-bold tracking-[0.28em] text-[#2f6b3a] uppercase">
                {who.name}
              </p>
              {@render pizza('mt-3 size-20 drop-shadow-md')}
              <p
                class="mt-3 font-display text-sm font-semibold tracking-wide text-[#c8322b] italic"
              >
                {hookOf(placement)}
              </p>
              <p
                class="mt-1 font-display text-[1.65rem] leading-[0.95] font-bold tracking-tight text-balance uppercase"
              >
                {offer}
              </p>
              <div class="mt-4">{@render scan('size-24')}</div>
              <p class="mt-3 text-[0.6rem] leading-snug text-[#1f1a17]/70">
                Point your camera at the code · join the VIP club · one per guest
              </p>
            </div>
            <div
              class="h-3 w-full bg-[repeating-linear-gradient(90deg,#c8322b_0_10px,#f7efdf_10px_20px)]"
            ></div>
          </div>
        {:else if shape === 'card'}
          <!-- counter card: a stand-up card beside the register -->
          <div
            class="w-full max-w-44 rounded-[3px] border-[3px] border-[#2f6b3a] bg-[#f7efdf] p-3 text-center shadow-xl shadow-black/20"
          >
            <p class="text-[0.5rem] font-bold tracking-[0.26em] text-[#2f6b3a] uppercase">
              {who.shortName}
            </p>
            <p class="mt-1.5 font-display text-xs font-semibold text-[#c8322b] italic">
              {hookOf(placement)}
            </p>
            <p
              class="mt-0.5 font-display text-base leading-[0.95] font-bold text-balance uppercase"
            >
              {offer}
            </p>
            <div class="mt-2.5">{@render scan('size-14')}</div>
            <p class="mt-1.5 text-[0.5rem] text-[#1f1a17]/70">One per guest · never expires</p>
          </div>
        {:else if shape === 'sticker'}
          <!-- box sticker: a round label on the lid, the least copy -->
          <div
            class="relative flex aspect-square w-full max-w-40 [transform:rotate(-6deg)] flex-col items-center justify-center rounded-full bg-[#c8322b] p-4 text-center text-[#f7efdf] shadow-xl shadow-black/25"
          >
            <div
              class="absolute inset-1.5 rounded-full border-2 border-dashed border-[#f7efdf]/70"
            ></div>
            <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{who.shortName}</p>
            <p
              class="mt-0.5 font-display text-[0.95rem] leading-[0.95] font-bold text-balance uppercase"
            >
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
            class="flex w-full max-w-56 items-center gap-3 rounded-[3px] bg-[#f7efdf] p-3 shadow-xl ring-1 shadow-black/20 ring-black/10"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                {@render pizza('size-5')}
                <p class="text-[0.5rem] font-bold tracking-[0.22em] text-[#2f6b3a] uppercase">
                  {who.shortName}
                </p>
              </div>
              <p class="mt-1.5 font-display text-xs font-semibold text-[#c8322b] italic">
                {hookOf(placement)}
              </p>
              <p
                class="mt-0.5 font-display text-[0.95rem] leading-[0.95] font-bold text-balance uppercase"
              >
                {offer}
              </p>
              <p class="mt-1.5 text-[0.5rem] text-[#1f1a17]/70">
                On your first visit · scan to claim
              </p>
            </div>
            <div class="shrink-0">{@render scan('size-12')}</div>
          </div>
        {:else}
          <!-- table tent: two faces, folded at the top -->
          <div class="w-full max-w-48 [perspective:600px]">
            <div
              class="origin-bottom [transform:rotateX(38deg)] rounded-t-[3px] bg-[#2f6b3a] px-3 py-1.5 text-center text-[#f7efdf]"
            >
              <p class="text-[0.5rem] font-bold tracking-[0.24em] uppercase">{who.shortName}</p>
            </div>
            <div
              class="flex items-center gap-3 rounded-b-[3px] bg-[#f7efdf] p-3 shadow-xl ring-1 shadow-black/25 ring-black/10"
            >
              <div class="shrink-0">{@render scan('size-12')}</div>
              <div class="min-w-0">
                <p class="font-display text-xs font-semibold text-[#c8322b] italic">
                  {hookOf(placement)}
                </p>
                <p
                  class="mt-0.5 font-display text-[0.95rem] leading-[0.95] font-bold text-balance uppercase"
                >
                  {offer}
                </p>
                <p class="mt-1.5 font-mono text-[0.5rem] tracking-wider text-[#1f1a17]/60">
                  Scan to join · gift by text &amp; email
                </p>
              </div>
            </div>
          </div>
        {/if}
        <figcaption
          class="mt-3 text-center text-[0.6rem] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {captionFor(shape, placement.place)}
        </figcaption>
      </figure>
    {/each}
  </div>
</SlideShell>
