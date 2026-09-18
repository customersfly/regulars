/**
 * The console's two secondary buttons. Neither is the lamp: a screen lights
 * exactly one control, and these are everything else on it.
 *
 * Both sit at the `cta` variant's radius rather than the base `rounded-xl`, so
 * a row holding the lit button and an outline beside it reads as one set of
 * controls instead of two.
 */

/** Charcoal: the brief's `bg-foreground text-background`. Applied over `variant="ghost"`. */
export const INK_BUTTON =
  'rounded-[0.875rem] bg-foreground font-bold text-background hover:bg-foreground/90 hover:text-background';

/** A hairline outline. Applied over `variant="outline"`. */
export const OUTLINE_BUTTON = 'rounded-[0.875rem] border-2 font-bold';
