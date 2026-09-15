<script lang="ts" module>
  // Each size names a height for the logo and a diameter for the monogram. A
  // logo is drawn at that height in its own proportions, capped at a width
  // (past which `object-contain` letterboxes it rather than cropping): three
  // heights beside a name in a row (two in the band on a phone, where the name
  // would truncate), four in a masthead, which is the email shell's own 240×64
  // box. The monogram is our drawing, so it keeps the circle.
  const SIZES = {
    xs: { logo: 'h-10 max-w-30', mark: 'size-10 text-base' },
    sm: { logo: 'h-11 max-w-33', mark: 'size-11 text-lg' },
    md: { logo: 'h-12 max-w-36', mark: 'size-12 text-xl' },
    lg: { logo: 'h-14 max-w-42', mark: 'size-14 text-2xl' },
    band: {
      logo: 'h-12 max-w-24 sm:h-14 sm:max-w-42',
      mark: 'size-12 text-xl sm:size-14 sm:text-2xl'
    },
    xl: { logo: 'h-16 max-w-64', mark: 'size-16 text-3xl' },
    '2xl': { logo: 'h-20 max-w-80', mark: 'size-20 text-3xl' }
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
  // height, its own width, never cropped, and no ring or backing of ours
  // around it — the same promise the email masthead keeps. So size is the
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
    class: className
  }: {
    name: string;
    logoKey: string | null;
    src?: string | null;
    size?: BrandMarkSize;
    class?: string;
  } = $props();
</script>

{#if src || logoKey}
  <img
    src={src ?? `/logos/${logoKey}`}
    alt="{name} logo"
    class={cn(SIZES[size].logo, 'block w-auto shrink-0 rounded-lg object-contain', className)}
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
