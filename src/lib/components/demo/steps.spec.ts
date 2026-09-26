import { describe, expect, it } from 'vitest';
import { DEMO_STEPS, STEPS_DONE, demoProgress } from './steps';

/**
 * The walkthrough's arrangement, pinned.
 *
 * Three surfaces read this array positionally and none of them type-checks the
 * reading: `DemoStepNumber` is a literal union of 1–4, the rail draws one chip
 * per entry and takes its progress as `step / length`, and the hub splits the
 * list by act and gives the owner act a **fixed** step offset of 3. Add a
 * fourth guest step and the owner card silently becomes step 4 twice over,
 * with the rail one chip wider than the type allows.
 */
describe('DEMO_STEPS', () => {
  it('is four steps, three guest then one owner', () => {
    expect(DEMO_STEPS.map((s) => s.act)).toEqual(['guest', 'guest', 'guest', 'owner']);
  });

  it('has a unique label per step', () => {
    // The rail and the pass both key their chips by label.
    expect(new Set(DEMO_STEPS.map((s) => s.label)).size).toBe(DEMO_STEPS.length);
  });

  it('keeps every rail label short enough to sit on one line', () => {
    for (const { label } of DEMO_STEPS) expect(label.length).toBeLessThanOrEqual(12);
  });

  it('gives every step copy, a role and a duration', () => {
    for (const step of DEMO_STEPS) {
      expect(step.title).not.toBe('');
      expect(step.role).not.toBe('');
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
