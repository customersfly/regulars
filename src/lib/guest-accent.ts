/**
 * The ink a restaurant's guest pages are printed in.
 *
 * The guest pages are one piece of paper for every restaurant — the cream stock,
 * the linen weave, the tear line — and that is deliberate (`guest-page.svelte`).
 * But printed in CustomersFly amber for all of them, every restaurant without a
 * logo was the same page with a different initial, which is a strange thing to
 * hand a guest of "your own VIP club". So a restaurant picks its ink.
 *
 * A short list, never a free colour. Each ink is `--primary-ink` for the guest
 * paper, and `--primary-ink` sets 11px text there — the restaurant's name on a
 * ticket, the countdown's caption — so every value below is measured, not
 * chosen by eye: at least 4.9:1 against the guest cream and 4.4:1 against its
 * muted fill, and `soft` is the monogram's fill, which the ink clears at 4.2:1
 * at the monogram's display size. A colour picker could not promise any of that.
 *
 * Framework-free and shared with the browser (the Settings page draws the
 * swatches from this list), so it must not import `$lib/server`; the guard in
 * `src/tests/meta.spec.ts` holds that.
 */

export interface GuestAccent {
  key: string;
  label: string;
  /** Text-weight ink, as `oklch()`. */
  ink: string;
  /** The monogram's fill behind the ink. */
  soft: string;
}

export const GUEST_ACCENTS = [
  { key: 'amber', label: 'Amber', ink: 'oklch(0.54 0.1206 66)', soft: 'oklch(0.93 0.036 66)' },
  { key: 'terracotta', label: 'Terracotta', ink: 'oklch(0.52 0.13 38)', soft: 'oklch(0.93 0.039 38)' },
  { key: 'burgundy', label: 'Burgundy', ink: 'oklch(0.46 0.13 15)', soft: 'oklch(0.93 0.039 15)' },
  { key: 'olive', label: 'Olive', ink: 'oklch(0.5 0.09 120)', soft: 'oklch(0.93 0.027 120)' },
  { key: 'forest', label: 'Forest', ink: 'oklch(0.48 0.08 155)', soft: 'oklch(0.93 0.024 155)' },
  { key: 'teal', label: 'Teal', ink: 'oklch(0.5 0.075 200)', soft: 'oklch(0.93 0.022 200)' },
  { key: 'navy', label: 'Navy', ink: 'oklch(0.45 0.09 260)', soft: 'oklch(0.93 0.027 260)' },
  { key: 'plum', label: 'Plum', ink: 'oklch(0.46 0.1 320)', soft: 'oklch(0.93 0.03 320)' }
] as const satisfies readonly GuestAccent[];

export type GuestAccentKey = (typeof GUEST_ACCENTS)[number]['key'];

/** The house ink, for a restaurant that has not chosen one. */
export const DEFAULT_GUEST_ACCENT: GuestAccentKey = 'amber';

/** A stored or posted value, as a key this list knows — anything else is null. */
export function parseGuestAccent(value: unknown): GuestAccentKey | null {
  return GUEST_ACCENTS.some((a) => a.key === value) ? (value as GuestAccentKey) : null;
}

/** The accent to draw with: the stored one, else the house amber. */
export function guestAccent(value: unknown): GuestAccent {
  const key = parseGuestAccent(value) ?? DEFAULT_GUEST_ACCENT;
  return GUEST_ACCENTS.find((a) => a.key === key)!;
}
