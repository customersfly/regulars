/**
 * The class strings the console repeats: two secondary buttons and the field.
 *
 * They live here rather than in `ui/` because the shared components they are
 * applied over (`Button`, `Input`, `Textarea`, `NativeSelect`) are not the
 * console's to restyle. When the foundation grows a charcoal button variant and
 * a Lamp field, these collapse into it.
 */

/** Charcoal: the brief's `bg-foreground text-background`. Applied over `variant="ghost"`. */
export const INK_BUTTON =
  'rounded-[0.875rem] bg-foreground font-bold text-background hover:bg-foreground/90 hover:text-background';

/** A hairline outline. Applied over `variant="outline"`. */
export const OUTLINE_BUTTON = 'rounded-[0.875rem] border-2 font-bold';

/**
 * A field on a card, which is where every console field sits: the ground
 * colour recessed into the card, the reverse of the brief's field on the
 * ground. `border-2` in the same colour so focus can turn the edge without the
 * control changing size.
 */
export const FIELD =
  'min-h-12 rounded-xl border-2 border-background bg-background px-3.5 text-[15px] md:text-[15px] focus-visible:border-ring focus-visible:ring-0 aria-invalid:border-destructive';
