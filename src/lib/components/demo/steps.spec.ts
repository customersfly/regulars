import { describe, expect, it } from 'vitest';
import { DEMO_STEPS, STEPS_DONE, demoProgress } from './steps';

/**
 * The walkthrough's arrangement, pinned.
 *
 * Three surfaces read this array positionally and none of them type-checks the
 * reading: `DemoStepNumber` is a literal union of 1–4, the rail draws one chip
 * per entry, and the hub pairs each step with the icon, link and call to action
 * at the same index of its own four-entry arrays. Add a step and the hub's
 * last card has no link, with the rail one chip wider than the type allows.
 */
describe('DEMO_STEPS', () => {
  it('is four steps', () => {
    expect(DEMO_STEPS).toHaveLength(4);
  });

  it('has a unique label per step', () => {
    // The rail and the hub both key their entries by label.
    expect(new Set(DEMO_STEPS.map((s) => s.label)).size).toBe(DEMO_STEPS.length);
  });

  it('keeps every rail label short enough to sit on one line', () => {
    for (const { label } of DEMO_STEPS) expect(label.length).toBeLessThanOrEqual(12);
  });

  it('gives every step copy and a duration', () => {
    for (const step of DEMO_STEPS) {
      expect(step.title).not.toBe('');
      expect(step.copy).not.toBe('');
      expect(step.takes).not.toBe('');
    }
  });
});

describe('demoProgress', () => {
  const at = new Date();

  it('counts either door as the offer used', () => {
    expect(demoProgress(null)).toBe('none');
    expect(demoProgress({ clickedAt: null, redeemedAt: null })).toBe('offer');
    expect(demoProgress({ clickedAt: at, redeemedAt: null })).toBe('used');
    expect(demoProgress({ clickedAt: null, redeemedAt: at })).toBe('used');
  });

  it('never settles the owner step, which nothing marks as read', () => {
    expect(STEPS_DONE.used).toBe(DEMO_STEPS.length - 1);
  });
});
