/**
 * The ink a restaurant's guest pages are printed in: a short list, never a free
 * colour. Each ink is `--primary-ink` on the guest paper and sets 11px text
 * there, so every value is measured, not chosen by eye: at least 4.9:1 against
 * the guest cream and 4.3:1 against its muted fill, and the ink clears `soft`
 * (the monogram's fill) at 4.2:1 at the monogram's display size.
 *
 * Framework-free and shared with the browser, so it must not import
 * `#lib/server` (guarded in `src/tests/meta.spec.ts`).
 */

export interface GuestAccent {
  key: string;
  label: string;
  /** Text-weight ink, as `oklch()`. */
  ink: string;
  /** The monogram's fill behind the ink. */
  soft: string;
  /** What a guest presses: the primary button's fill, the ticked checkbox, the focus ring. */
  fill: string;
  /** Text on `fill` — measured against it, like the ink against the cream. */
  onFill: string;
}

/** Cream text for a dark ink fill; dark text for the house amber's light one. */
const CREAM = 'oklch(0.985 0.012 85)';

/**
 * The guest paper: the app's tokens as every guest page pins them, light whatever
 * the device's mode, on a flat cream ground. `guest-page.svelte` writes them onto
 * `:root`; the contrast spec measures them with the inks.
 */
export const GUEST_PAPER = {
  background: CREAM,
  foreground: 'oklch(0.22 0.02 50)',
  card: 'oklch(1 0 0)',
  'card-foreground': 'oklch(0.22 0.02 50)',
  popover: CREAM,
  'popover-foreground': 'oklch(0.22 0.02 50)',
  secondary: 'oklch(0.96 0.008 80)',
  'secondary-foreground': 'oklch(0.32 0.015 55)',
  muted: 'oklch(0.94 0.01 80)',
  'muted-foreground': 'oklch(0.45 0.02 60)',
  accent: 'oklch(0.96 0.008 80)',
  'accent-foreground': 'oklch(0.32 0.015 55)',
  destructive: 'oklch(0.5 0.17 25)',
  border: 'oklch(0.86 0.01 80)',
  // A field's edge clears 3:1 on the cream, on white and on the secondary fill
  // the consent row sits on (WCAG 1.4.11).
  input: 'oklch(0.62 0.012 75)'
} as const;

export const GUEST_ACCENTS = [
  {
    // The house fill stays the app's light amber, with dark text on it.
    key: 'amber',
    label: 'Amber',
    ink: 'oklch(0.54 0.1206 66)',
    soft: 'oklch(0.93 0.036 66)',
    fill: 'oklch(0.8 0.152 78)',
    onFill: 'oklch(0.2137 0.0212 62)'
  },
  {
    key: 'terracotta',
    label: 'Terracotta',
    ink: 'oklch(0.52 0.13 38)',
    soft: 'oklch(0.93 0.039 38)',
    fill: 'oklch(0.52 0.13 38)',
    onFill: CREAM
  },
  {
    key: 'burgundy',
    label: 'Burgundy',
    ink: 'oklch(0.46 0.13 15)',
    soft: 'oklch(0.93 0.039 15)',
    fill: 'oklch(0.46 0.13 15)',
    onFill: CREAM
  },
  {
    key: 'olive',
    label: 'Olive',
    ink: 'oklch(0.5 0.09 120)',
    soft: 'oklch(0.93 0.027 120)',
    fill: 'oklch(0.5 0.09 120)',
    onFill: CREAM
  },
  {
    key: 'forest',
    label: 'Forest',
    ink: 'oklch(0.48 0.08 155)',
    soft: 'oklch(0.93 0.024 155)',
    fill: 'oklch(0.48 0.08 155)',
    onFill: CREAM
  },
  {
    key: 'teal',
    label: 'Teal',
    ink: 'oklch(0.5 0.075 200)',
    soft: 'oklch(0.93 0.022 200)',
    fill: 'oklch(0.5 0.075 200)',
    onFill: CREAM
  },
  {
    key: 'navy',
    label: 'Navy',
    ink: 'oklch(0.45 0.09 260)',
    soft: 'oklch(0.93 0.027 260)',
    fill: 'oklch(0.45 0.09 260)',
    onFill: CREAM
  },
  {
    key: 'plum',
    label: 'Plum',
    ink: 'oklch(0.46 0.1 320)',
    soft: 'oklch(0.93 0.03 320)',
    fill: 'oklch(0.46 0.1 320)',
    onFill: CREAM
  }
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
