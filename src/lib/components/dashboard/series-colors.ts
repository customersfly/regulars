/**
 * One colour per series, wherever it is drawn: the results tiles and chart, the
 * automation pages, the chooser. No owner series takes `--chart-1`, which in dark
 * mode is the lamp itself, so the lit tile stays the one lamp on the screen.
 * Every slot clears 3:1 on the card in both modes (docs/decisions.md, "chart palette").
 */
export const SERIES = {
  signups: 'var(--chart-2)',
  clicks: 'var(--chart-4)',
  redemptions: 'var(--chart-5)',
  reviews: 'var(--chart-3)',
  /** What an automation has handed out: offers, rewards, invites. Never on a page with reviews. */
  sent: 'var(--chart-3)',
  /** A ratio is drawn as a meter in the ink, as the campaign cards draw their rate bar. */
  rate: 'var(--foreground)'
} as const;
