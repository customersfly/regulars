import { describe, expect, it } from 'vitest';
import { firstName } from './guest-name';

describe('firstName', () => {
  it('greets by the first word of a full name', () => {
    expect(firstName('Elena Rossi')).toBe('Elena');
    expect(firstName('Mary Ann van der Berg')).toBe('Mary');
  });

  it('is the whole name when the guest gave one word', () => {
    expect(firstName('Elena')).toBe('Elena');
  });

  it('ignores the whitespace guests type around and between words', () => {
    expect(firstName('  Elena   Rossi ')).toBe('Elena');
    expect(firstName('Elena\tRossi')).toBe('Elena');
  });

  it('is empty for an empty name rather than throwing', () => {
    expect(firstName('')).toBe('');
    expect(firstName('   ')).toBe('');
  });
});
