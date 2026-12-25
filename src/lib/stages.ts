import { DAY_MS, HOUR_MS } from '#lib/wall-clock.js';

/**
 * When each automatic message goes out, shared with the browser (the handbook's journey figure,
 * the campaign screens). `#lib/server/stages.ts` builds the selections on these numbers, so a
 * page that states a timing reads it from here and cannot drift from what the job does.
 */

export type StageKind = 'reminder' | 'review-request' | 'referral-invite';

export interface StageTiming {
  /** The clock: the offer going out, or the guest first using it. */
  after: 'issue' | 'use';
  /** How long after the clock the stage is due. */
  opens: number;
  /**
   * How long after the clock it ages out, never sent. Bounded so the first run after a
   * stretch with the schedule off cannot mail every offer ever issued.
   */
  closes: number;
  /** Restaurant-local hours a send may go out in, [from, to); null for any hour. */
  hours: { from: number; to: number } | null;
}

export const STAGE_TIMING = {
  reminder: { after: 'issue', opens: 4 * DAY_MS, closes: 7 * DAY_MS, hours: null },
  // Closes where the review request opens, so no run owes a guest both.
  'referral-invite': {
    after: 'use',
    opens: HOUR_MS,
    closes: DAY_MS,
    // A late dinner would otherwise be a text at midnight. The window outlasts the night,
    // so a held invite always meets a morning run.
    hours: { from: 9, to: 21 },
  },
  'review-request': { after: 'use', opens: DAY_MS, closes: 3 * DAY_MS, hours: null },
} satisfies Record<StageKind, StageTiming>;

/** The order the hourly job works in: the shortest windows first, so a reminder cohort cannot crowd them out. */
export const STAGE_ORDER: readonly StageKind[] = ['referral-invite', 'review-request', 'reminder'];

/**
 * How old a friend's first use may be and still pay their referrer. Wide, unlike the stages:
 * the reward is a promise already made, so a restaurant paused for a fortnight catches up.
 */
export const REWARD_LOOKBACK_DAYS = 30;

/** Restaurant-local. Not midnight: a greeting at 00:05 reads as a machine. */
export const BIRTHDAY_SEND_HOUR = 9;
