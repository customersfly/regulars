import { expect, it } from 'vitest';
import { changeAfterFrame, changeSentence } from './change.ts';
import { rangeFor } from './series.ts';

const range = rangeFor('30d');

it('calls a change too small to show as a percentage level, never "up 0%"', () => {
  expect(changeSentence({ value: 301, ratio: 1 / 300 }, range)).toBe(
    '301 in the last 30 days, level with the 30 before',
  );
  expect(changeAfterFrame({ value: 299, ratio: -1 / 300 }, range)).toBe(
    '299, level with the 30 before',
  );
  expect(changeAfterFrame({ value: 202, ratio: 0.01 }, range)).toBe('202, up 1% on the 30 before');
});
