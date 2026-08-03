import { describe, expect, it } from 'vitest';
import { parseBroadcastForm } from './broadcast-form';

const NY = 'America/New_York';

// Noon in New York on 2026-07-30 (EDT, so 16:00Z) — a clock where "today",
// "this afternoon" and "yesterday" all mean something in the restaurant's zone.
const NOON = new Date('2026-07-30T16:00:00Z');

function form(over: Record<string, string> = {}) {
  const data = new FormData();
  const values = {
    name: 'Summer special',
    subject: 'A treat for you',
    body: 'Come by this week.',
    templateId: '',
    scheduledFor: '',
    offerEndsAt: '',
    ...over
  };
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe('parseBroadcastForm', () => {
  it('reads the send time on the restaurant clock, not the server clock', () => {
    const { message, parsed } = parseBroadcastForm(
      form({ scheduledFor: '2026-08-15T18:00' }),
      NY,
      NOON
    );
    expect(message).toBeNull();
    expect(parsed.scheduledFor?.toISOString()).toBe('2026-08-15T22:00:00.000Z');
  });

  it('accepts an afternoon time that would already be past if misread as UTC', () => {
    // 13:30 in New York is 17:30Z — ninety minutes ahead of the injected noon.
    // Misread as UTC it would be two and a half hours in the past.
    const { message, parsed } = parseBroadcastForm(
      form({ scheduledFor: '2026-07-30T13:30' }),
      NY,
      NOON
    );
    expect(message).toBeNull();
    expect(parsed.scheduledFor?.toISOString()).toBe('2026-07-30T17:30:00.000Z');
  });

  it('rejects a send time that has passed on the restaurant clock', () => {
    const { message } = parseBroadcastForm(form({ scheduledFor: '2026-07-30T09:00' }), NY, NOON);
    expect(message).toBe('Please choose a send time in the future.');
  });

  it('calls an unparseable send time invalid, not past', () => {
    const { message } = parseBroadcastForm(form({ scheduledFor: 'tomorrow-ish' }), NY, NOON);
    expect(message).toBe('Please enter a valid send time.');
  });

  it('makes an offer end date good through the end of that day where the restaurant is', () => {
    const { message, parsed } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-08-15' }),
      NY,
      NOON
    );
    expect(message).toBeNull();
    expect(parsed.offerEndsAt?.toISOString()).toBe('2026-08-16T03:59:59.999Z');
  });

  it('accepts today as an end date — the offer still has the evening to live', () => {
    // The old UTC-midnight parse made "today" already past by the afternoon.
    const { message, parsed } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-07-30' }),
      NY,
      NOON
    );
    expect(message).toBeNull();
    expect(parsed.offerEndsAt!.getTime()).toBeGreaterThan(NOON.getTime());
  });

  it('rejects yesterday as already passed', () => {
    const { message } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-07-29' }),
      NY,
      NOON
    );
    expect(message).toBe('The offer end date has already passed.');
  });

  it('still refuses an end date without an offer to end', () => {
    const { message } = parseBroadcastForm(form({ offerEndsAt: '2026-08-15' }), NY, NOON);
    expect(message).toBe('An offer end date only applies when the broadcast includes an offer.');
  });
});
