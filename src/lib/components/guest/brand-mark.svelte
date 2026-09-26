<script lang="ts" module>
  // Each size names a box the logo is fitted into in its own proportions (never
  // cropped), a diameter for the monogram, and `pad`, the width of the ticket
  // stub a logo is mounted on, which sets its notches.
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

  // The restaurant's mark: the uploaded logo, or the monogram the emails open
  // with (`monogramLetter` is the one answer to "which letter"). Size it with
  // the `size` prop, never a `size-*` class through `class`: tailwind-merge
  // would let it beat the logo's height and square it again. `framed={false}`
  // draws the bare file for the email preview, which cannot draw the stub.
  // `src` draws a logo picked but not yet uploaded, and wins over `logoKey`.
  // `tone` picks the monogram's disc: `soft` is the tinted disc the app uses,
  // `filled` the solid one the guest pages print, in the restaurant's ink.
  let {
    name,
    logoKey,
    src = null,
    size = '2xl',
    framed = true,
    tone = 'soft',
    class: className
  }: {
    name: string;
    logoKey: string | null;
    src?: string | null;
    size?: BrandMarkSize;
    framed?: boolean;
    tone?: 'soft' | 'filled';
    class?: string;
  } = $props();

  let logo = $derived(src ?? (logoKey ? `/logos/${logoKey}` : null));
</script>

{#if logo && framed}
  <!-- Two elements: a mask clips its own element's shadow, so the wrapper carries it. -->
  <div class={cn('stub-edge w-fit shrink-0', SIZES[size].pad, className)}>
    <div class="stub">
      <img
        src={logo}
        alt="{name} logo"
        class={cn(SIZES[size].logo, 'block h-auto w-auto rounded-[3px]')}
      />
    </div>
  </div>
{:else if logo}
  <img
    src={logo}
    alt="{name} logo"
    class={cn(SIZES[size].logo, 'block h-auto w-auto shrink-0 rounded-lg', className)}
  />
{:else}
  <div
    class={cn(
      SIZES[size].mark,
      'flex shrink-0 items-center justify-center rounded-full font-display font-bold',
      tone === 'filled'
        ? 'bg-primary text-primary-foreground'
        : // `--mark-soft` is the restaurant's ink on the guest paper; elsewhere the amber tint.
          'bg-[var(--mark-soft,color-mix(in_oklab,var(--primary)_15%,transparent))] text-primary-ink ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}

<style>
  .stub-edge {
    filter: drop-shadow(0 0 0.6px color-mix(in oklab, var(--foreground) 45%, transparent))
      drop-shadow(0 1px 1.5px oklch(0.3 0.03 50 / 0.12));
  }

  /* A notch punched in each side, kept inside the padding so it never bites the logo. */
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

  .stub::after {
    content: '';
    position: absolute;
    inset: calc(var(--pad) * 0.55);
    border: 1px dashed color-mix(in oklab, var(--foreground) 28%, transparent);
    border-radius: calc(var(--pad) * 0.35);
    pointer-events: none;
  }
</style>
