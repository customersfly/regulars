import { describe, expect, it } from 'vitest';
import { bearerToken, secretMatches } from './secrets';

describe('secretMatches', () => {
  it('matches an identical secret', () => {
    expect(secretMatches('s3cret', 's3cret')).toBe(true);
  });

  it('refuses a different one, including a prefix of the right answer', () => {
    expect(secretMatches('s3cret', 's3cr3t')).toBe(false);
    expect(secretMatches('s3c', 's3cret')).toBe(false);
    expect(secretMatches('s3cretx', 's3cret')).toBe(false);
  });

  it('never matches when the expectation is unset', () => {
    // The case that matters: a deploy missing CRON_SECRET must reject every
    // caller rather than accept every caller.
    expect(secretMatches('anything', undefined)).toBe(false);
    expect(secretMatches('anything', '')).toBe(false);
    expect(secretMatches(undefined, undefined)).toBe(false);
    expect(secretMatches('', '')).toBe(false);
  });

  it('refuses a missing credential against a set expectation', () => {
    expect(secretMatches(undefined, 's3cret')).toBe(false);
    expect(secretMatches('', 's3cret')).toBe(false);
  });
});

describe('bearerToken', () => {
  const withHeader = (value?: string) =>
    new Request('https://test.local/api/cron/messages', {
      headers: value === undefined ? {} : { authorization: value }
    });

  it('reads the token out of a Bearer header', () => {
    expect(bearerToken(withHeader('Bearer abc123'))).toBe('abc123');
  });

  it('accepts any casing of the scheme', () => {
    expect(bearerToken(withHeader('bearer abc123'))).toBe('abc123');
    expect(bearerToken(withHeader('BEARER abc123'))).toBe('abc123');
  });

  it('returns undefined rather than a blank token', () => {
    expect(bearerToken(withHeader())).toBeUndefined();
    expect(bearerToken(withHeader('Bearer'))).toBeUndefined();
    expect(bearerToken(withHeader('Bearer   '))).toBeUndefined();
  });

  it('ignores a different scheme', () => {
    expect(bearerToken(withHeader('Basic abc123'))).toBeUndefined();
  });
});
