/**
 * The class strings the console repeats: two secondary buttons and its tables.
 *
 * They live here rather than in `ui/` because the shared components they are
 * applied over (`Button`, `Table`) are not the console's to restyle. `Button`
 * has since grown `cta-charcoal` with the same fill, but moving `INK_BUTTON` onto
 * it drops the ghost variant's dark-mode hover: a design call, not a tidy-up.
 */

/** Charcoal: the brief's `bg-foreground text-background`. Applied over `variant="ghost"`. */
export const INK_BUTTON =
  'bg-foreground font-bold text-background hover:bg-foreground/90 hover:text-background';

/** A hairline outline. Applied over `variant="outline"`. */
export const OUTLINE_BUTTON = 'border-2 font-bold';

/**
 * The console's list tables, applied over `ui/table`: a card that scrolls
 * sideways, small bold heads, and rows ruled in the ground colour.
 */
export const TABLE_CARD = 'overflow-x-auto rounded-3xl bg-card shadow-hard';
export const TABLE_HEAD_ROW = 'border-b-2 border-background hover:bg-transparent';
export const TABLE_HEAD = 'h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground';
export const TABLE_ROW = 'border-background last:border-0 hover:bg-accent';
export const TABLE_CELL = 'px-4 py-3.5 align-top';
