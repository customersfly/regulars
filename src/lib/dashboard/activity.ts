/**
 * The last few things that actually happened, for the results page's activity
 * card. Declared here, beside `stats.ts`, because the component cannot import
 * from `$lib/server`.
 *
 * Every field is already rendered: the age is a string because `formatAge`
 * lives on the server, and the restaurant's zone is what a date is read in.
 * The card draws what it is given and computes nothing.
 */

/** Which of the four things happened. Picks the row's icon, nothing else. */
export type ActivityKind = 'signup' | 'click' | 'redemption' | 'review';

export interface ActivityItem {
  /** Unique within one list; the `{#each}` key. */
  id: string;
  kind: ActivityKind;
  /** What happened, in four words: "New VIP signup". */
  title: string;
  /** Who or what it was about. Empty when there is nothing to add. */
  detail: string;
  /** How long ago, already worded: "12 minutes ago". */
  age: string;
}

/** How many rows the card shows, and the limit each query is asked for. */
export const ACTIVITY_LIMIT = 6;
