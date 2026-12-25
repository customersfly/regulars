import type { Redemption } from '#lib/redemption.js';
import type { DayPoint } from './series.js';

/**
 * What the Results page is drawn from: counted by `#lib/server/dashboard.ts`, or sample figures
 * the demo lays over the same shape. Declared here so the browser can share it.
 */

export interface DashboardStats {
  /** Today in the restaurant's zone, `YYYY-MM-DD`: the buckets are its days, not the reader's. */
  today: string;
  timezone: string;
  /** Which tiles are drawn and which rate is named. */
  redemption: Redemption;
  /** All time. Every offer figure is the welcome offer's. */
  signups: number;
  issued: number;
  /** Offers whose link was used; a call is a click. */
  clicked: number;
  /** Of those, the offers whose guest called to order. */
  called: number;
  redeemed: number;
  /** Used by the restaurant's current mode (`use-rule.ts`). */
  used: number;
  /** `used / issued`, null before anything was issued. */
  rate: number | null;
  reviews: ReviewSummary | null;
  /** Only words the empty review chart: is a Google listing connected? */
  hasPlaceId: boolean;
  history: DashboardHistory;
  /** Signups by source; empty unless there is a partner code or a referred signup. */
  sources: SourceStats[];
}

/** One point per local day over the last `HISTORY_DAYS`, oldest first, missing days left out. */
export interface DashboardHistory {
  signups: DayPoint[];
  /** Welcome offers by the day of their first click. */
  clicks: DayPoint[];
  /** Welcome offers by the day they were redeemed in store. */
  redemptions: DayPoint[];
  /** Google's review total, the last reading of each day that had one. A level. */
  reviews: DayPoint[];
  /** The last reading before the history began, so a chart can open at the right level. */
  reviewBaseline: number | null;
}

export interface ReviewSummary {
  /** The first reading ever taken: the baseline "net new" counts from. */
  start: number;
  current: number;
  rating: number | null;
  since: Date;
  updatedAt: Date;
}

/** Where guests joined: the restaurant's own code (`id` null), referrals, or a partner code. */
export interface SourceStats {
  id: string | null;
  kind: 'direct' | 'referral' | 'partner';
  name: string;
  retired: boolean;
  /** Signups by local day. */
  signups: DayPoint[];
  /** Of those, by the same signup day, the guests whose welcome offer counts as used. */
  used: DayPoint[];
}

export type ActivityKind = 'signup' | 'click' | 'call' | 'redemption' | 'review';

/** One thing that happened, already worded. */
export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  /** "12 minutes ago", worded on the server so the page and its hydration agree. */
  age: string;
}

/** How many events the activity list shows. */
export const ACTIVITY_LIMIT = 6;
