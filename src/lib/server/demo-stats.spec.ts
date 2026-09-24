import { describe, expect, it } from 'vitest';
import { addDays, HISTORY_DAYS } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import { DEMO_BASELINE, demoHistory } from './demo';
import { withDemoBaseline } from './demo-stats';

/** The demo's overlay is a pure function of the counted figures: no database needed. */

const TODAY = '2026-07-22';

function counted(over: Partial<DashboardStats> = {}): DashboardStats {
  return {
    today: TODAY,
    timezone: 'America/New_York',
    redemption: 'both',
    signups: 0,
    signupsThisWeek: 0,
    issued: 0,
    clicked: 0,
    redeemed: 0,
    used: 0,
    rate: null,
    reviews: null,
    hasPlaceId: false,
    history: { signups: [], clicks: [], redemptions: [], reviews: [], reviewBaseline: null },
    sources: [],
    ...over
  };
}

describe('the demo baseline, laid over the counted figures', () => {
  it('adds the live counts to the baseline and rates the sum', () => {
    const stats = withDemoBaseline(
      counted({ signups: 2, signupsThisWeek: 2, issued: 2, clicked: 1, redeemed: 1, used: 2 })
    );

    expect(stats).toMatchObject({
      signups: DEMO_BASELINE.totalSignups + 2,
      signupsThisWeek: DEMO_BASELINE.signupsThisWeek + 2,
      issued: DEMO_BASELINE.totalSignups + 2,
      clicked: DEMO_BASELINE.offersClicked + 1,
      redeemed: DEMO_BASELINE.offersRedeemed + 1,
      used: DEMO_BASELINE.offersUsed + 2
    });
    expect(stats.rate).toBe(stats.used / stats.issued);
  });

  it('counts the baseline’s uses by the same door rule as the live ones', () => {
    expect(withDemoBaseline(counted({ redemption: 'online' })).used).toBe(
      DEMO_BASELINE.offersClicked
    );
    expect(withDemoBaseline(counted({ redemption: 'in-store' })).used).toBe(
      DEMO_BASELINE.offersRedeemed
    );
  });

  it('puts a visitor’s activity on the day it happened, not all on today', () => {
    const threeDaysAgo = addDays(TODAY, -3);
    const stats = withDemoBaseline(
      counted({
        history: {
          signups: [{ day: threeDaysAgo, value: 1 }],
          clicks: [{ day: TODAY, value: 1 }],
          redemptions: [],
          reviews: [],
          reviewBaseline: null
        }
      })
    );
    const generated = demoHistory(TODAY);
    const on = (series: { day: string; value: number }[], day: string) =>
      series.find((p) => p.day === day)!.value;

    expect(on(stats.history.signups, threeDaysAgo)).toBe(on(generated.signups, threeDaysAgo) + 1);
    expect(on(stats.history.signups, TODAY)).toBe(on(generated.signups, TODAY));
    expect(on(stats.history.clicks, TODAY)).toBe(on(generated.clicks, TODAY) + 1);
  });

  it('keeps every day the longest range reads, and the baseline’s reviews', () => {
    const stats = withDemoBaseline(counted());
    expect(stats.history.signups).toHaveLength(HISTORY_DAYS + 1);
    expect(stats.reviews).toMatchObject({
      start: DEMO_BASELINE.googleReviewsStart,
      current: DEMO_BASELINE.googleReviewsCurrent
    });
    expect(stats.sources).toEqual([]);
  });
});
