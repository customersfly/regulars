import { describe, expect, it } from 'vitest';
import { addDays, flowDelta, HISTORY_DAYS, levelDelta, rangeFor } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import { DEMO_BASELINE, demoHistory, withDemoBaseline } from './demo-stats';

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

describe('demoHistory', () => {
  const TODAY = '2026-07-29';

  it('covers every day the deltas reach back to', () => {
    // HISTORY_DAYS + 1, inclusive of `today - HISTORY_DAYS`.
    const h = demoHistory(TODAY);
    expect(h.signups).toHaveLength(HISTORY_DAYS + 1);
    expect(h.clicks).toHaveLength(HISTORY_DAYS + 1);
    expect(h.redemptions).toHaveLength(HISTORY_DAYS + 1);
    expect(h.signups[0].day).toBe(addDays(TODAY, -HISTORY_DAYS));
    expect(h.signups.at(-1)!.day).toBe(TODAY);
  });

  it('gives every range a comparison, so no tile silently loses its percentage', () => {
    const h = demoHistory(TODAY);
    for (const key of ['7d', '30d', '90d'] as const) {
      const range = rangeFor(key);
      expect(flowDelta(h.signups, TODAY, range).ratio, `signups ${key}`).not.toBeNull();
      expect(flowDelta(h.clicks, TODAY, range).ratio, `clicks ${key}`).not.toBeNull();
      expect(flowDelta(h.redemptions, TODAY, range).ratio, `redemptions ${key}`).not.toBeNull();
      expect(
        levelDelta(h.reviews, TODAY, range, h.reviewBaseline)?.ratio,
        `reviews ${key}`
      ).not.toBeNull();
    }
  });

  it('is stable for a given day, so the chart does not reshuffle between loads', () => {
    expect(demoHistory(TODAY)).toEqual(demoHistory(TODAY));
  });

  it('keeps a day’s clicks below its signups, so the funnel reads the right way up', () => {
    const h = demoHistory(TODAY);
    const signupsByDay = new Map(h.signups.map((p) => [p.day, p.value]));
    for (const point of h.clicks) {
      expect(point.value, point.day).toBeLessThanOrEqual(signupsByDay.get(point.day) ?? 0);
    }
    // The counter is the quieter door: fewer redemptions than clicks.
    const sum = (points: { value: number }[]) => points.reduce((n, p) => n + p.value, 0);
    expect(sum(h.redemptions)).toBeGreaterThan(0);
    expect(sum(h.redemptions)).toBeLessThan(sum(h.clicks));
    for (const point of h.redemptions) {
      expect(point.value, point.day).toBeLessThanOrEqual(signupsByDay.get(point.day) ?? 0);
    }
  });

  it('climbs from the baseline’s starting review count to its current one', () => {
    const h = demoHistory(TODAY);
    expect(h.reviews[0].value).toBe(DEMO_BASELINE.googleReviewsStart);
    expect(h.reviews.at(-1)!.value).toBe(DEMO_BASELINE.googleReviewsCurrent);
  });
});
