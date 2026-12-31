import { expect, it } from 'vitest';
import { gsm7, segments } from '#lib/sms.js';
import { BIRTHDAY, SIGNUP, TIMELINE } from './journey.ts';

it('draws every sample text as one text, as the real ones are sent', () => {
  const samples = [SIGNUP.sample, BIRTHDAY.sample, ...TIMELINE.flatMap((n) => n.sample ?? [])];
  expect(samples).toHaveLength(6);
  expect(samples.filter((text) => segments(gsm7(text)) > 1)).toEqual([]);
});
