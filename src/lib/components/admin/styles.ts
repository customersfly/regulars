/**
 * The class strings the console repeats: two secondary buttons.
 *
 * They live here rather than in `ui/` because the shared components they are
 * applied over (`Button`, `Input`, `Textarea`, `NativeSelect`) are not the
 * console's to restyle. When the foundation grows a charcoal button variant,
 * these collapse into it.
 */

/** Charcoal: the brief's `bg-foreground text-background`. Applied over `variant="ghost"`. */
export const INK_BUTTON =
  'rounded-[0.875rem] bg-foreground font-bold text-background hover:bg-foreground/90 hover:text-background';

/** A hairline outline. Applied over `variant="outline"`. */
export const OUTLINE_BUTTON = 'rounded-[0.875rem] border-2 font-bold';
