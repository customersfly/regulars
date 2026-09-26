import { describe, expect, it } from 'vitest';
import { SETUP_CHECKS, setupGaps } from './setup-state';

/** Everything present, so each test can knock out exactly one thing. */
const COMPLETE = {
  isDemo: false,
  redemption: 'online',
  orderingUrl: 'https://order.oleana.test',
  address: '134 Hampshire St, Cambridge, MA 02139',
  googleReviewUrl: 'https://g.page/r/test/review',
  contactEmail: 'hello@oleana.test',
  hasOwner: true
};

describe('setupGaps', () => {
  it('reports a fully provisioned restaurant as ready', () => {
    expect(setupGaps(COMPLETE)).toEqual({ kind: 'ready' });
  });

  it.each([
    ['ordering-url', { orderingUrl: null }],
    ['address', { address: null }],
    ['review-link', { googleReviewUrl: null }],
    ['contact-email', { contactEmail: null }],
    ['owner', { hasOwner: false }]
  ])('flags %s on its own', (key, missing) => {
    const state = setupGaps({ ...COMPLETE, ...missing });

    expect(state.kind).toBe('gaps');
    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual([key]);
  });

  it('does not want an ordering site from an in-store-only restaurant', () => {
    expect(setupGaps({ ...COMPLETE, redemption: 'in-store', orderingUrl: null })).toEqual({
      kind: 'ready'
    });
    const both = setupGaps({ ...COMPLETE, redemption: 'both', orderingUrl: null });
    expect(both.kind === 'gaps' && both.gaps.map((g) => g.key)).toEqual(['ordering-url']);
    // A mode the code does not know reads as online, the strict verdict.
    const odd = setupGaps({ ...COMPLETE, redemption: 'counter', orderingUrl: null });
    expect(odd.kind).toBe('gaps');
  });

  it('treats an empty string like a missing value', () => {
    // The email footer falls back on blank via `||`, so the dashboard has to agree.
    const state = setupGaps({ ...COMPLETE, address: '', contactEmail: '' });

    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual([
      'address',
      'contact-email'
    ]);
  });

  it('lists every gap in the declared order, not the order they were checked', () => {
    const state = setupGaps({
      isDemo: false,
      redemption: 'online',
      orderingUrl: null,
      address: null,
      googleReviewUrl: null,
      contactEmail: null,
      hasOwner: false
    });

    expect(state.kind === 'gaps' && state.gaps.map((g) => g.key)).toEqual(
      SETUP_CHECKS.map((c) => c.key)
    );
  });

  it('says "demo" rather than "ready" for the demo restaurant', () => {
    // The demo has no owner on purpose, so an empty gap list would render as Ready.
    expect(setupGaps({ ...COMPLETE, isDemo: true, hasOwner: false })).toEqual({ kind: 'demo' });
  });

  it('gives every check a label, a settled name and a consequence', () => {
    for (const check of SETUP_CHECKS) {
      expect(check.label.length).toBeGreaterThan(0);
      expect(check.have.length).toBeGreaterThan(0);
      expect(check.consequence.length).toBeGreaterThan(0);
    }
  });
});
