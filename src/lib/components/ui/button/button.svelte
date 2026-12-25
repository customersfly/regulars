<script lang="ts" module>
  import { cn, type WithElementRef } from '#lib/utils.js';
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
  import { tv } from '#lib/utils.js';
  import type { VariantProps } from 'tailwind-variants';

  export const buttonVariants = tv({
    base: "group/button inline-flex shrink-0 items-center justify-center rounded-xl border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground [a]:hover:bg-primary/80',
        outline:
          'border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50',
        // One pair of tints for both modes, measured on the dialog's ground where
        // these sit: the label clears 4.5:1 at rest and on hover (4.59:1 light,
        // 4.98:1 dark). A dark hover at 30% left it at 3.99:1.
        destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/20',
        // Amber as text is the ink, never the lamp (1.3:1 on the ground).
        link: 'text-primary-ink underline-offset-4 hover:underline',
        // The call to action: one block, one fill, the arrow inline and nudged
        // on hover. `cta` is the lamp, the one lit control on a screen: charcoal
        // text on amber. The base's `rounded-xl` is the control radius all three share.
        cta: 'bg-primary font-bold text-primary-foreground hover:bg-primary/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // `cta-charcoal` is the same block with the ground's own ink as text, for
        // a screen whose lamp is already spent elsewhere.
        'cta-charcoal':
          'bg-foreground font-bold text-background hover:bg-foreground/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // `cta-inverse` is charcoal with lit text, and counts as the lamp.
        // Charcoal in both modes: `primary-foreground` never flips, so the pair
        // stays 10.69:1 in the dark, where `foreground` would be near-white.
        'cta-inverse':
          'bg-primary-foreground font-bold text-primary hover:bg-primary-foreground/90 [&_svg]:transition-transform hover:[&_svg:last-child]:translate-x-0.5',
        // The quiet partner of the three above: a heavier outline, no fill.
        'cta-outline':
          'border-2 border-border bg-transparent font-bold text-foreground hover:bg-muted aria-expanded:bg-muted dark:border-input dark:hover:bg-input/50',
        // A guest page's other door, with size `guest`: the restaurant's ink as
        // an outline, so the one filled thing on the screen stays the lamp. The
        // border is the ink, not the fill: the house amber's fill is 1.8:1 on cream.
        'guest-outline':
          'border-2 border-primary-ink bg-transparent text-primary-ink hover:bg-primary/10 hover:text-foreground',
        // The doors on a filled ticket, which is itself in the restaurant's ink.
        'guest-inverse': 'bg-primary-foreground text-primary hover:bg-primary-foreground/90',
        'guest-inverse-outline':
          'border-2 border-primary-foreground bg-transparent text-primary-foreground hover:bg-primary-foreground/10',
      },
      size: {
        // Sized for the call-to-action variants, and for any control a guest
        // taps on a phone: 48px is the floor for a thumb at a table.
        'cta-sm': "h-11 gap-2 px-4 text-sm [&_svg:not([class*='size-'])]:size-4",
        cta: "h-13 gap-2.5 px-7 text-base [&_svg:not([class*='size-'])]:size-4",
        guest: "h-13 gap-2 px-6 text-base font-bold [&_svg:not([class*='size-'])]:size-4",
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
        'icon-lg': 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  });

  export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
  export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

  export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
    WithElementRef<HTMLAnchorAttributes> & {
      variant?: ButtonVariant;
      size?: ButtonSize;
      /**
       * A submit in flight: announced as busy and refusing a second press, but
       * still focusable. `disabled` would drop focus to the page body mid-request,
       * so a keyboard or screen-reader user loses their place.
       */
      pending?: boolean;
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
    pending = false,
    onclick,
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
    {onclick}
    {...restProps}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    bind:this={ref}
    data-slot="button"
    class={cn(buttonVariants({ variant, size }), pending && 'cursor-progress', className)}
    {type}
    {disabled}
    aria-disabled={pending || undefined}
    aria-busy={pending || undefined}
    onclick={(event) => {
      // A second press while the first is in flight does nothing, Enter included.
      if (pending) event.preventDefault();
      else onclick?.(event as MouseEvent & { currentTarget: EventTarget & HTMLButtonElement });
    }}
    {...restProps}
  >
    {@render children?.()}
  </button>
{/if}
