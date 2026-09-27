import { describe, expect, it } from 'vitest';
import { INVITE_HOURS, STAGES } from '$lib/server/stages';
import { segments, STOP_NOTICE } from '$lib/sms';
import { DAY_MS, HOUR_MS } from '$lib/wall-clock';
import {
  BIRTHDAY,
  DOORS,
  INTRO,
  INVITE_HOURS as SHOWN_HOURS,
  LOOP,
  MERGE,
  SAMPLE_RESTAURANT,
  SIGNUP,
  TIMELINE,
  WINDOWS
} from './journey';

// The figure states timings and quotes texts as facts. These hold them to the
// code they describe, since nothing at runtime would notice them drifting.

const NOW = new Date('2026-07-22T12:00:00Z');

/** Every string in the figure's data, however nested. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

const COPY = strings([INTRO, MERGE, LOOP, DOORS, SIGNUP, TIMELINE, BIRTHDAY]);
const SAMPLES = [...TIMELINE.map((node) => node.sample), BIRTHDAY.sample].filter(
  (sample): sample is string => sample !== undefined
);

describe('the journey figure', () => {
  it('states the windows the stages actually use', () => {
    const hoursBefore = (date: Date) => (NOW.getTime() - date.getTime()) / HOUR_MS;

    const reminder = STAGES.reminder.window(NOW);
    expect(hoursBefore(reminder.to)).toBe(WINDOWS.reminder.fromDays * 24);
    expect(hoursBefore(reminder.from)).toBe(WINDOWS.reminder.toDays * 24);

    const review = STAGES['review-request'].window(NOW);
    expect(hoursBefore(review.to)).toBe((WINDOWS['review-request'].fromDays * DAY_MS) / HOUR_MS);
    expect(hoursBefore(review.from)).toBe(WINDOWS['review-request'].toDays * 24);

    const invite = STAGES['referral-invite'].window(NOW);
    expect(hoursBefore(invite.to)).toBe(WINDOWS['referral-invite'].fromHours);
    expect(hoursBefore(invite.from)).toBe(WINDOWS['referral-invite'].toHours);
  });

  it('states the hours the invite actually keeps', () => {
    expect(SHOWN_HOURS).toEqual(INVITE_HOURS);
  });

  it('quotes texts the way the templates assemble them', () => {
    expect(SAMPLES.length).toBeGreaterThan(0);
    for (const sample of SAMPLES) {
      expect(sample.startsWith(`${SAMPLE_RESTAURANT}:`)).toBe(true);
      expect(sample.endsWith(STOP_NOTICE)).toBe(true);
      // One segment, like the real ones: a quoted text that would be billed twice misleads.
      expect(segments(sample)).toBe(1);
    }
  });

  it('keeps to the copy rules', () => {
    expect(COPY.length).toBeGreaterThan(0);
    for (const text of COPY) {
      expect(text).not.toMatch(/[–—]/);
    }
  });

  it('names the invite as the one node partner guests miss', () => {
    const partial = TIMELINE.filter((node) => node.doors.length < DOORS.length);
    expect(partial.map((node) => node.key)).toEqual(['referral-invite']);
    expect(partial[0].doors).not.toContain('partner');
  });
});
