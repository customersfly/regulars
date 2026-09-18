/**
 * The Lamp vocabulary this section repeats. Written once here rather than
 * re-typed in nine components, so a card in the offer library and a card in
 * the campaign editor cannot drift apart.
 *
 * Fields sit inside cards everywhere in this section, so they are filled with
 * the ground rather than the card: the mock's "card on card" field has no edge
 * at all. Only the 2px border changes on an error, so nothing moves.
 */

/** A surface on the ground. */
export const CARD = 'rounded-3xl bg-card p-6 shadow-hard';

/** A section heading, in the display face. Card titles stay sans. */
export const SECTION_TITLE = 'font-display text-3xl';
export const SECTION_TEXT = 'max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground';

export const CARD_TITLE = 'text-xl font-bold tracking-tight';
/** The caption under a card title, and under a field. */
export const HINT = 'text-[13px] leading-snug text-muted-foreground';

/** One chip shape for the section: status, counts, anything pill-shaped. */
export const CHIP =
  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold';
export const CHIP_QUIET = `${CHIP} bg-background text-foreground`;
/** Charcoal carrying the amber disc: a thing that is running. */
export const CHIP_LIVE = `${CHIP} bg-foreground text-background`;

/** Charcoal button. Every action that is not the screen's one lit control. */
export const CHARCOAL_BTN = 'bg-foreground font-bold text-background hover:bg-foreground/90';
export const OUTLINE_BTN = 'border-2 bg-transparent font-bold';

/** A promo code, set as a dashed ticket stub. */
export const CODE_CHIP =
  'inline-flex rounded-lg border-2 border-dashed border-border px-2 py-1 font-mono text-xs tracking-[0.1em] text-foreground uppercase';

/** Fields, on a card. */
export const INPUT =
  'h-12 rounded-xl border-2 border-background bg-background px-3.5 text-[15px] md:text-[15px]';
export const TEXTAREA =
  'min-h-24 rounded-xl border-2 border-background bg-background px-3.5 py-3 text-[15px] md:text-[15px]';
/** `NativeSelect` puts `class` on its wrapper, so the select itself is reached through it. */
export const SELECT =
  'w-full [&>select]:h-12 [&>select]:rounded-xl [&>select]:border-2 [&>select]:border-background [&>select]:bg-background [&>select]:pr-10 [&>select]:pl-3.5 [&>select]:text-[15px]';
export const LABEL = 'text-sm font-medium';

/** A row inside a card: a hairline above it, none above the first. */
export const ROW = 'border-t border-muted py-3.5 first:border-t-0';

/**
 * The mock's switch is larger than the primitive's and inverts its thumb: the
 * lamp is the on colour, and the thumb is charcoal on it. The thumb is not
 * exposed as a prop, so it is reached through the root and flagged important,
 * which is the only way past the primitive's own `group-data` rules.
 */
export const SWITCH =
  'h-7! w-12! p-[3px] data-unchecked:bg-border! dark:data-unchecked:bg-border! [&_[data-slot=switch-thumb]]:size-[22px]! [&_[data-slot=switch-thumb]]:bg-card! [&_[data-slot=switch-thumb]]:data-checked:translate-x-5! [&_[data-slot=switch-thumb]]:data-checked:bg-foreground!';
/** A switch that is on and cannot be turned off is not the lamp: it stays grey. */
export const SWITCH_FIXED = `${SWITCH} data-checked:bg-border!`;

/**
 * A dialog is its own screen: wider than the default, with a display title.
 * The primitive centres its header until `sm` and hangs a grey footer bar off
 * negative margins sized for its own `p-4`; both are undone here, since this
 * content is set at `p-6` and reads left-aligned at every width.
 */
export const DIALOG = 'gap-3.5 rounded-3xl p-6 sm:max-w-lg';
export const DIALOG_HEAD = 'place-items-start text-left';
export const DIALOG_TITLE = 'font-display text-2xl';
export const DIALOG_TEXT = 'text-left text-[15px] leading-relaxed text-pretty';
export const DIALOG_FOOT = 'mx-0 mb-0 gap-2.5 rounded-none border-t-0 bg-transparent p-0 pt-2';
