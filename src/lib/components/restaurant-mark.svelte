<script lang="ts" module>
  // Each size names a box the logo is fitted into in its own proportions (never cropped), a
  // diameter for the monogram, and `pad`, the width of the stub a logo is mounted on.
  const SIZES = {
    sm: { logo: 'max-h-11 max-w-33', pad: '[--pad:6px]', mark: 'size-11 text-lg' },
    md: { logo: 'max-h-12 max-w-36', pad: '[--pad:6px]', mark: 'size-12 text-xl' },
    band: {
      logo: 'max-h-12 max-w-24 sm:max-h-14 sm:max-w-42',
      pad: '[--pad:6px] sm:[--pad:7px]',
      mark: 'size-12 text-xl sm:size-14 sm:text-2xl',
    },
  } as const;

  export type RestaurantMarkSize = keyof typeof SIZES;
</script>

<script lang="ts">
  import { monogramLetter } from '#lib/monogram.js';
  import { cn } from '#lib/utils.js';

  /**
   * A restaurant's mark in the app: its uploaded logo on a printed stub, or the monogram the
   * emails open with. Size it with `size`, never a `size-*` class, which would square a logo.
   */
  let {
    name,
    logoKey,
    size,
    class: className,
  }: {
    name: string;
    logoKey: string | null;
    size: RestaurantMarkSize;
    class?: string;
  } = $props();
</script>

{#if logoKey}
  <!-- Two elements: a mask clips its own element's shadow, so the wrapper carries it. -->
  <div class={cn('stub-edge w-fit shrink-0', SIZES[size].pad, className)}>
    <div class="stub">
      <img
        src="/logos/{logoKey}"
        alt="{name} logo"
        class={cn(SIZES[size].logo, 'block h-auto w-auto rounded-[3px]')}
      />
    </div>
  </div>
{:else}
  <div
    class={cn(
      SIZES[size].mark,
      'flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-display font-bold text-primary-ink ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className,
    )}
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}

<style>
  /* The printed stub's soft edge: a hairline and a small drop, as card stock casts. */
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
