<script lang="ts" module>
  import { cn, type WithElementRef } from '$lib/utils.js';
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
  import { type VariantProps, tv } from 'tailwind-variants';

  export const buttonVariants = tv({
    base: "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-xl border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 active:not-aria-[haspopup]:translate-y-px aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground [a]:hover:bg-primary/80',
        outline:
          'border-border bg-background hover:bg-muted hover:text-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
        destructive:
          'bg-destructive/10 hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/20 text-destructive focus-visible:border-destructive/40 dark:hover:bg-destructive/30',
        link: 'text-primary underline-offset-4 hover:underline',
        // The product's one call to action. It used to be hand-written seven
        // times — a pill with its arrow sat in a second, nested circle, each
        // copy with its own shadow. One pill, one fill, the arrow inline and
        // nudged on hover. `cta-inverse` is the same control on an amber band.
        // `cta` is the lamp: the one lit control on a screen, charcoal text on
        // amber. `cta-inverse` is charcoal with lit text, for a light ground.
        cta: 'rounded-[0.875rem] bg-primary font-bold text-primary-foreground hover:bg-primary/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // `cta-charcoal` is the same block with the ground's own ink as text, for
        // a screen whose lamp is already spent elsewhere.
        'cta-charcoal':
          'rounded-[0.875rem] bg-foreground font-bold text-background hover:bg-foreground/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // Charcoal in both modes: `primary-foreground` never flips, so the pair
        // stays 10.69:1 in the dark, where `foreground` would be near-white.
        'cta-inverse':
          'rounded-[0.875rem] bg-primary-foreground font-bold text-primary hover:bg-primary-foreground/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // A guest page's other door, with size `guest`: the restaurant's ink as
        // an outline, so the one filled thing on the screen stays the lamp.
        'guest-outline':
          'border-2 border-primary bg-transparent text-primary-ink hover:bg-primary/10 hover:text-foreground'
      },
      size: {
        // Sized for the call-to-action variants, and for any control a guest
        // taps on a phone: 48px is the floor for a thumb at a table.
        'cta-sm': "h-11 gap-2 px-4 text-sm [&_svg:not([class*='size-'])]:size-4",
        cta: "h-13 gap-2.5 px-7 text-base [&_svg:not([class*='size-'])]:size-4",
        guest:
          "h-13 gap-2 rounded-[0.875rem] px-6 text-base font-bold [&_svg:not([class*='size-'])]:size-4",
        default:
          'h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        icon: 'size-8',
        'icon-xs':
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        'icon-sm':
          'size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg',
        'icon-lg': 'size-9'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  });

  export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
  export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

  export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
    WithElementRef<HTMLAnchorAttributes> & {
      variant?: ButtonVariant;
      size?: ButtonSize;
    };
</script>

<script lang="ts">
  let {
    class: className,
    variant = 'default',
    size = 'default',
    ref = $bindable(null),
    href = undefined,
    type = 'button',
    disabled,
    children,
    ...restProps
  }: ButtonProps = $props();
</script>

{#if href}
  <a
    bind:this={ref}
    data-slot="button"
    class={cn(buttonVariants({ variant, size }), className)}
    href={disabled ? undefined : href}
    aria-disabled={disabled}
    role={disabled ? 'link' : undefined}
    tabindex={disabled ? -1 : undefined}
    {...restProps}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    bind:this={ref}
    data-slot="button"
    class={cn(buttonVariants({ variant, size }), className)}
    {type}
    {disabled}
    {...restProps}
  >
    {@render children?.()}
  </button>
{/if}
