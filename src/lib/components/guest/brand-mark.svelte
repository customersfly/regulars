<script lang="ts" module>
  // Each size names a box for the logo and a diameter for the monogram. A logo
  // is fitted into that box in its own proportions, both dimensions `auto`
  // under both maxima, exactly as the email masthead fits it: a logo wider
  // than the box gets shorter rather than letterboxed inside its stub. Three
  // heights beside a name in a row (two in the band on a phone, where the name
  // would truncate), four in a masthead, which is the email shell's own 240×64
  // box. The monogram is our drawing, so it keeps the circle. `pad` is the
  // width of the ticket stub a logo is mounted on, which sets its notches.
  const SIZES = {
    xs: { logo: 'max-h-10 max-w-30', pad: '[--pad:5px]', mark: 'size-10 text-base' },
    sm: { logo: 'max-h-11 max-w-33', pad: '[--pad:6px]', mark: 'size-11 text-lg' },
    md: { logo: 'max-h-12 max-w-36', pad: '[--pad:6px]', mark: 'size-12 text-xl' },
    lg: { logo: 'max-h-14 max-w-42', pad: '[--pad:7px]', mark: 'size-14 text-2xl' },
    band: {
      logo: 'max-h-12 max-w-24 sm:max-h-14 sm:max-w-42',
      pad: '[--pad:6px] sm:[--pad:7px]',
      mark: 'size-12 text-xl sm:size-14 sm:text-2xl'
    },
    xl: { logo: 'max-h-16 max-w-64', pad: '[--pad:9px]', mark: 'size-16 text-3xl' },
    '2xl': { logo: 'max-h-20 max-w-80', pad: '[--pad:11px]', mark: 'size-20 text-3xl' }
  } as const;

  export type BrandMarkSize = keyof typeof SIZES;
</script>

<script lang="ts">
  import { cn } from '$lib/utils';
  import { monogramLetter } from '$lib/monogram';

  // The restaurant's mark: the uploaded logo, or the same initial badge the
  // restaurant's emails open with — `monogramLetter` is the one answer to
  // "which letter", so the owner is promised one fallback and gets one
  // (decisions.md §37).
  //
  // It lives under `guest/` because the guest pages are who it is *for*, but
  // the owner dashboard's header band and the settings page's brand preview
  // render it too. That is the point of them: an owner deciding whether their
  // logo works is looking at the component their guests look at, not at a
  // second drawing of the same idea.
  //
  // A logo keeps the shape it was uploaded in (decisions.md §57): a fixed
  // height, its own width, never cropped — the same promise the email
  // masthead keeps. It is mounted on a ticket stub rather than a ring: card
  // stock, a punched notch in each side and a dashed rule inside, the gift
  // ticket's tear line drawn small. The stub follows the logo's shape, so it
  // frames a wordmark and a square mark alike. `framed={false}` draws the bare
  // file, for the one preview of a surface (email) that cannot draw the stub. So size is the
  // `size` prop and never a `size-*` or `text-*` class through `class`:
  // tailwind-merge would let `size-12` beat the logo's `h-12` and square it
  // again. `class` is for margins and the monogram's ring offset.
  //
  // `src` is the one way to draw a mark that has no key yet: the admin forms
  // preview a logo the moment it is picked, before any upload has happened, and
  // that preview has to be the component a guest meets rather than a second
  // drawing of it. It wins over `logoKey` while it is set, and falls back to
  // the monogram with it — an admin replacing a logo sees the replacement.
  let {
    name,
    logoKey,
    src = null,
    size = '2xl',
    framed = true,
    class: className
  }: {
    name: string;
    logoKey: string | null;
    src?: string | null;
    size?: BrandMarkSize;
    framed?: boolean;
    class?: string;
  } = $props();
</script>

{#if (src || logoKey) && framed}
  <!-- Two elements because a mask clips everything on its element, shadow
       included: the stub is masked, and the wrapper's drop-shadow follows the
       masked outline, so the edge is drawn round the notches too. -->
  <div class={cn('stub-edge w-fit shrink-0', SIZES[size].pad, className)}>
    <div class="stub">
      <img
        src={src ?? `/logos/${logoKey}`}
        alt="{name} logo"
        class={cn(SIZES[size].logo, 'block h-auto w-auto rounded-[3px]')}
      />
    </div>
  </div>
{:else if src || logoKey}
  <img
    src={src ?? `/logos/${logoKey}`}
    alt="{name} logo"
    class={cn(SIZES[size].logo, 'block h-auto w-auto shrink-0 rounded-lg', className)}
  />
{:else}
  <div
    class={cn(
      SIZES[size].mark,
      // `--mark-soft` is the restaurant's ink fill on the guest paper
      // (`guest-page.svelte`); everywhere else it falls back to the amber tint.
      'flex shrink-0 items-center justify-center rounded-full bg-[var(--mark-soft,color-mix(in_oklab,var(--primary)_15%,transparent))] font-display font-bold text-primary-ink ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}

<style>
  .stub-edge {
    /* Mixed from the foreground, so the edge reads on cream and on espresso. */
    filter: drop-shadow(0 0 0.6px color-mix(in oklab, var(--foreground) 45%, transparent))
      drop-shadow(0 1px 1.5px oklch(0.3 0.03 50 / 0.12));
  }

  /* Card stock with a notch punched in each side, cut by the same radial mask
     the sign-in docket uses along its foot, so it reads against any ground the
     mark is placed on. The notch stays inside the padding and clear of the
     dashed rule, so it never bites the logo. */
  .stub {
    --notch: max(3px, calc(var(--pad) * 0.5));
    position: relative;
    padding: var(--pad);
    background: var(--card);
    border-radius: calc(var(--pad) * 0.7);
    mask-image:
      radial-gradient(circle at 0 50%, #0000 var(--notch), #000 calc(var(--notch) + 0.5px)),
      radial-gradient(circle at 100% 50%, #0000 var(--notch), #000 calc(var(--notch) + 0.5px));
    mask-composite: intersect;
  }

  /* The perforation, inset in the stub rather than across it. */
  .stub::after {
    content: '';
    position: absolute;
    inset: calc(var(--pad) * 0.55);
    border: 1px dashed color-mix(in oklab, var(--foreground) 28%, transparent);
    border-radius: calc(var(--pad) * 0.35);
    pointer-events: none;
  }
</style>
