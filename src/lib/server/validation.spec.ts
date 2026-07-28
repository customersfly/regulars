import { describe, expect, it } from 'vitest';
import {
  EMAIL_RE,
  isReservedSlug,
  isValidTimeZone,
  parseCheckAmountCents,
  slugProblem,
  uniqueViolationConstraint
} from './validation';

describe('EMAIL_RE', () => {
  it.each([
    'a@b.co',
    'first.last@sub.domain.example',
    "o'brien@pub.ie",
    'plus+tag@gmail.com',
    'UPPER@CASE.COM'
  ])('accepts %s', (address) => {
    expect(EMAIL_RE.test(address)).toBe(true);
  });

  it.each(['', 'nope', 'no@domain', 'no-at.example.com', 'two@@at.com', 'spaces in@test.com'])(
    'rejects %s',
    (address) => {
      expect(EMAIL_RE.test(address)).toBe(false);
    }
  );
});

describe('slugProblem', () => {
  it.each(['fioritaly', 'the-oak-room', 'a1', 'x2-y3'])('accepts %s', (slug) => {
    expect(slugProblem(slug)).toBeNull();
  });

  it.each([
    ['a', 'too short'],
    ['x'.repeat(41), 'too long'],
    ['Fioritaly', 'uppercase'],
    ['the--oak', 'double hyphen'],
    ['-lead', 'leading hyphen'],
    ['trail-', 'trailing hyphen'],
    ['has space', 'space'],
    ['emoji-🍕', 'non-ascii']
  ])('rejects %s (%s)', (slug) => {
    expect(slugProblem(slug)).toBeTypeOf('string');
  });

  it('rejects reserved route names whatever the casing', () => {
    expect(slugProblem('admin')).toBeTypeOf('string');
    expect(isReservedSlug('admin')).toBe(true);
    // The check has to be case-insensitive even though the slug rule already
    // bans uppercase — the two rules are enforced independently, and a
    // reserved-word bypass would collide with a real route.
    expect(isReservedSlug('ADMIN')).toBe(true);
    expect(isReservedSlug('Demo')).toBe(true);
    expect(isReservedSlug('fioritaly')).toBe(false);
  });
});

describe('parseCheckAmountCents', () => {
  it.each([
    ['12.34', 1234],
    ['0.01', 1],
    ['100', 10_000],
    ['99999.99', 9_999_999],
    // Floating point: 8.115 * 100 is 811.4999... and must not truncate down.
    ['8.115', 812]
  ])('parses %s to %i cents', (raw, cents) => {
    expect(parseCheckAmountCents(raw)).toBe(cents);
  });

  it.each(['', '0', '-5', '100000', '1000000', 'abc', 'NaN', 'Infinity', '  '])(
    'refuses %s',
    (raw) => {
      expect(parseCheckAmountCents(raw)).toBeNull();
    }
  );

  it('refuses the ceiling itself, so the bound is exclusive at both ends', () => {
    expect(parseCheckAmountCents('99999.999')).toBeTypeOf('number');
    expect(parseCheckAmountCents('100000')).toBeNull();
  });
});

describe('isValidTimeZone', () => {
  it('accepts canonical IANA zones', () => {
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Europe/London')).toBe(true);
  });

  it('rejects anything not in the canonical list', () => {
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('US/Eastern')).toBe(false); // a legacy alias, not canonical
  });

  it('rejects UTC, which the canonical list does not contain', () => {
    // Surprising but correct: `Intl.supportedValuesOf('timeZone')` omits UTC
    // and the whole Etc/* family. It matters that this stays consistent with
    // the timezone picker, which is populated from that same list — the form
    // never offers UTC, so the validator never has to accept it. (`time.ts`
    // still *formats* in UTC as its fallback for an unusable zone; that is a
    // different question from what an admin may choose.)
    expect(isValidTimeZone('UTC')).toBe(false);
    expect(isValidTimeZone('Etc/UTC')).toBe(false);
  });
});

describe('uniqueViolationConstraint', () => {
  it('names the constraint from a driver error', () => {
    expect(uniqueViolationConstraint({ code: '23505', constraint: 'offer_customer_active_uq' })).toBe(
      'offer_customer_active_uq'
    );
  });

  it('looks inside `cause`, which is where the neon driver puts it', () => {
    const wrapped = new Error('insert failed', {
      cause: { code: '23505', constraint: 'offer_code_unique' }
    });
    expect(uniqueViolationConstraint(wrapped)).toBe('offer_code_unique');
  });

  it('falls back to the message text when the driver names no constraint', () => {
    const e = new Error('duplicate key value violates unique constraint "message_claim_uq"');
    expect(uniqueViolationConstraint(e)).toBe('message_claim_uq');
  });

  it('returns an empty string — not null — for a unique violation it cannot name', () => {
    // The distinction is load-bearing: callers test `!== null` to mean "this
    // was a duplicate", and '' still has to satisfy that.
    expect(uniqueViolationConstraint({ code: '23505' })).toBe('');
    expect(uniqueViolationConstraint(new Error('duplicate key value'))).toBe('');
  });

  it('returns null for anything that is not a unique violation', () => {
    expect(uniqueViolationConstraint(new Error('connection reset'))).toBeNull();
    expect(uniqueViolationConstraint({ code: '23503' })).toBeNull();
    expect(uniqueViolationConstraint(undefined)).toBeNull();
    expect(uniqueViolationConstraint(null)).toBeNull();
  });
});
