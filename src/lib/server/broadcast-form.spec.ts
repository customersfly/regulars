import { describe, expect, it } from 'vitest';
import { parseBroadcastForm } from './broadcast-form';

const NY = 'America/New_York';

// Noon in New York on 2026-07-30 (EDT, so 16:00Z).
const NOON = new Date('2026-07-30T16:00:00Z');

/** The name, promo code and origin are all spent out of an SMS body's budget. */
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
    // 13:30 in New York is 17:30Z; misread as UTC it would be in the past.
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
});

describe('the channels a broadcast sends on', () => {
  it('defaults to email, and reads an unrecognised value the same way', () => {
    // A typo in a posted field must not start texting a restaurant's list.
    expect(parseBroadcastForm(form(), ctx()).parsed.channels).toBe('email');
    expect(parseBroadcastForm(form({ channels: 'carrier-pigeon' }), ctx()).parsed.channels).toBe(
      'email'
    );
  });

  it('accepts each of the three real values', () => {
    for (const channels of ['email', 'both', 'sms']) {
      const { parsed } = parseBroadcastForm(form({ channels, smsBody: 'Wings tonight.' }), ctx());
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
    // Hidden inputs carry the email draft along; rejecting it would 400 over a field not on screen.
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
    expect(message).toMatch(/^The text message is \d+ characters too long/);
  });

  it('measures that budget against this deployment, not a round number', () => {
    // 40 characters: inside production's budget for an offer drop, outside a preview's longer-host one.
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
