<script lang="ts" module>
  import { tv } from '#lib/utils.js';
  import type { VariantProps } from 'tailwind-variants';

  // The one status chip. A chip is a block in the other surface's colour, so
  // `plain` (on a card) is the ground and `ground` (on the ground) is a card.
  // `ink` is a running state, `alert` a stop or a pause, `off` the caption grey.
  // None is ever the lamp; `lit` adds the lamp's disc to a chip instead.
  export const badgeVariants = tv({
    base: 'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3',
    variants: {
      variant: {
        plain: 'bg-background text-foreground [a]:hover:bg-muted',
        ground: 'bg-card text-foreground shadow-hard',
        ink: 'bg-foreground text-background',
        // A tint, so the ground shows through: 8% keeps the label at 4.5:1 on the
        // ground, a card and a hovered table row (4.59:1, where 12% gave 4.32:1).
        alert: 'bg-destructive/8 text-destructive',
        off: 'bg-background text-muted-foreground',
        // On a card, for a quiet state (retired, demo): the card's own muted fill.
        muted: 'bg-muted text-muted-foreground',
      },
      size: {
        sm: 'px-2.5 py-1 text-xs font-bold',
        md: 'px-3 py-1.5 text-caption font-bold',
      },
    },
    defaultVariants: {
      variant: 'plain',
      size: 'md',
    },
  });

  export type BadgeVariant = VariantProps<typeof badgeVariants>['variant'];
  export type BadgeSize = VariantProps<typeof badgeVariants>['size'];
</script>

<script lang="ts">
  import type { HTMLAnchorAttributes } from 'svelte/elements';
  import { cn, type WithElementRef } from '#lib/utils.js';

  let {
    ref = $bindable(null),
    href,
    class: className,
    variant = 'plain',
    size = 'md',
    lit = false,
    children,
    ...restProps
  }: WithElementRef<HTMLAnchorAttributes> & {
    variant?: BadgeVariant;
    size?: BadgeSize;
    /** The lamp's disc before the label: a restaurant that is live, a campaign that is on. */
    lit?: boolean;
  } = $props();
</script>

<svelte:element
  this={href ? 'a' : 'span'}
  bind:this={ref}
  data-slot="badge"
  {href}
  class={cn(badgeVariants({ variant, size }), className)}
  {...restProps}
>
  {#if lit}<span class="size-[7px] rounded-full bg-primary" aria-hidden="true"></span>{/if}
  {@render children?.()}
</svelte:element>
