import { describe, expect, it } from 'vitest';
import { parseBroadcastForm } from './broadcast-form';

const NY = 'America/New_York';

// Noon in New York on 2026-07-30 (EDT, so 16:00Z) — a clock where "today",
// "this afternoon" and "yesterday" all mean something in the restaurant's zone.
const NOON = new Date('2026-07-30T16:00:00Z');

/**
 * What the parser needs beyond the form itself. The restaurant's name, the
 * selected template's promo code and the origin are all spent out of an SMS
 * body's 160-character budget, so the validator cannot answer without them.
 */
function ctx(over: Record<string, unknown> = {}) {
  return {
    timeZone: NY,
    restaurantName: 'Testaurant',
    templates: [{ id: 't1', promoCode: 'WINGS50' }],
    origin: 'https://customersfly.com',
    now: NOON,
    ...over
  };
}

function form(over: Record<string, string> = {}) {
  const data = new FormData();
  const values = {
    name: 'Summer special',
    subject: 'A treat for you',
    body: 'Come by this week.',
    channels: 'email',
    smsBody: '',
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
      ctx()
    );
    expect(message).toBeNull();
    expect(parsed.scheduledFor?.toISOString()).toBe('2026-08-15T22:00:00.000Z');
  });

  it('accepts an afternoon time that would already be past if misread as UTC', () => {
    // 13:30 in New York is 17:30Z — ninety minutes ahead of the injected noon.
    // Misread as UTC it would be two and a half hours in the past.
    const { message, parsed } = parseBroadcastForm(
      form({ scheduledFor: '2026-07-30T13:30' }),
      ctx()
    );
    expect(message).toBeNull();
    expect(parsed.scheduledFor?.toISOString()).toBe('2026-07-30T17:30:00.000Z');
  });

  it('rejects a send time that has passed on the restaurant clock', () => {
    const { message } = parseBroadcastForm(form({ scheduledFor: '2026-07-30T09:00' }), ctx());
    expect(message).toBe('Please choose a send time in the future.');
  });

  it('calls an unparseable send time invalid, not past', () => {
    const { message } = parseBroadcastForm(form({ scheduledFor: 'tomorrow-ish' }), ctx());
    expect(message).toBe('Please enter a valid send time.');
  });

  it('makes an offer end date good through the end of that day where the restaurant is', () => {
    const { message, parsed } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-08-15' }),
      ctx()
    );
    expect(message).toBeNull();
    expect(parsed.offerEndsAt?.toISOString()).toBe('2026-08-16T03:59:59.999Z');
  });

  it('accepts today as an end date — the offer still has the evening to live', () => {
    // The old UTC-midnight parse made "today" already past by the afternoon.
    const { message, parsed } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-07-30' }),
      ctx()
    );
    expect(message).toBeNull();
    expect(parsed.offerEndsAt!.getTime()).toBeGreaterThan(NOON.getTime());
  });

  it('rejects yesterday as already passed', () => {
    const { message } = parseBroadcastForm(
      form({ templateId: 't1', offerEndsAt: '2026-07-29' }),
      ctx()
    );
    expect(message).toBe('The offer end date has already passed.');
  });

  it('still refuses an end date without an offer to end', () => {
    const { message } = parseBroadcastForm(form({ offerEndsAt: '2026-08-15' }), ctx());
    expect(message).toBe('An offer end date only applies when the campaign includes an offer.');
  });
});

describe('the channels a broadcast sends on', () => {
  it('defaults to email, and reads an unrecognised value the same way', () => {
    // The conservative direction. A typo in a posted field must not be able to
    // start texting a restaurant's list.
    expect(parseBroadcastForm(form(), ctx()).parsed.channels).toBe('email');
    expect(parseBroadcastForm(form({ channels: 'carrier-pigeon' }), ctx()).parsed.channels).toBe(
      'email'
    );
  });

  it('accepts each of the three real values', () => {
    for (const channels of ['email', 'both', 'sms']) {
      const { parsed } = parseBroadcastForm(
        form({ channels, smsBody: 'Wings tonight.' }),
        ctx()
      );
      expect(parsed.channels).toBe(channels);
    }
  });

  it('needs a text body once it texts', () => {
    const { message } = parseBroadcastForm(form({ channels: 'both' }), ctx());
    expect(message).toBe('Please write the text message.');
  });

  it('stops needing a subject and a body once it only texts', () => {
    const { message } = parseBroadcastForm(
      form({ channels: 'sms', subject: '', body: '', smsBody: 'Wings tonight.' }),
      ctx()
    );
    expect(message).toBeNull();
  });

  it('stops measuring a subject and a body once it only texts', () => {
    // The editor carries both as hidden inputs so a channel switch never loses
    // typed copy — which means an over-long draft from email mode rides along
    // with a text-only save. Rejecting it would 400 the owner over a field
    // that is not on screen, with no visible way to fix it.
    const { message } = parseBroadcastForm(
      form({
        channels: 'sms',
        subject: 'x'.repeat(200),
        body: 'y'.repeat(5000),
        smsBody: 'Wings tonight.'
      }),
      ctx()
    );
    expect(message).toBeNull();
  });

  it('keeps the text body when the broadcast goes back to email only', () => {
    // An owner comparing the two by flipping the picker must not lose what they
    // typed; the drain reads the column only when the channel is on.
    const { parsed } = parseBroadcastForm(
      form({ channels: 'email', smsBody: 'Wings tonight.' }),
      ctx()
    );
    expect(parsed.smsBody).toBe('Wings tonight.');
  });

  it('refuses a text that would not fit one message, and says by how much', () => {
    const { message } = parseBroadcastForm(
      form({ channels: 'both', smsBody: 'x'.repeat(200) }),
      ctx()
    );
    // The number, not just "too long": the budget is arithmetic the owner
    // cannot see, so "N characters too long" is the only actionable form.
    expect(message).toMatch(/^The text message is \d+ characters too long/);
  });

  it('measures that budget against this deployment, not a round number', () => {
    // The same body fits in production and does not on a preview, where the
    // offer link is ~35 characters longer.
    // 40 characters: comfortably inside production's 45 for an offer drop, and
    // outside the preview's, which the longer host eats ~16 characters of.
    const smsBody = 'x'.repeat(40);
    const fields = { channels: 'both', templateId: 't1', smsBody };
    expect(parseBroadcastForm(form(fields), ctx()).message).toBeNull();
    expect(
      parseBroadcastForm(form(fields), ctx({ origin: 'https://pr-142-customersfly-com.pages.dev' }))
        .message
    ).toMatch(/characters too long/);
  });

  it('leaves more room when there is no offer to carry', () => {
    const smsBody = 'x'.repeat(100);
    expect(parseBroadcastForm(form({ channels: 'sms', smsBody }), ctx()).message).toBeNull();
    expect(
      parseBroadcastForm(form({ channels: 'sms', templateId: 't1', smsBody }), ctx()).message
    ).toMatch(/characters too long/);
  });
});
