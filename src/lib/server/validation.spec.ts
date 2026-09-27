import { describe, expect, it } from 'vitest';
import { formOf } from '../../tests/support/requests';
import {
  EMAIL_RE,
  formText,
  isReservedSlug,
  isValidTimeZone,
  partnerKeyProblem,
  slugProblem
} from './validation';

describe('formText', () => {
  it('trims a field, and reads a missing field or a file as empty', () => {
    const form = formOf({ name: '  Ada  ', logo: new File(['x'], 'logo.png') });
    expect(formText(form, 'name')).toBe('Ada');
    expect(formText(form, 'absent')).toBe('');
    expect(formText(form, 'logo')).toBe('');
  });
});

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

describe('partnerKeyProblem', () => {
  it('holds a key to the slug’s shape, in its own words', () => {
    expect(partnerKeyProblem('barber-shop')).toBeNull();
    expect(partnerKeyProblem('a')).toBe('The code name is too short.');
    expect(partnerKeyProblem('Barber')).toBeTypeOf('string');
  });

  it('allows a reserved route name, since a key is never a route segment', () => {
    expect(partnerKeyProblem('admin')).toBeNull();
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
