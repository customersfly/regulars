import { beforeEach, describe, expect, it } from 'vitest';
import { findRow, resetDb } from '../../../tests/support/db';
import { setEnv } from '../../../tests/support/env';
import { makeMessage, makeWelcomedOffer } from '../../../tests/support/seed';
import { signedRequest, signSvix } from '../../../tests/support/svix-sign';
import { customer, message } from '$lib/server/db/schema';
import { POST } from './+server';

// The webhook end to end: a real Request, the real signature check, the real
// ledger update. Signatures are minted independently with node:crypto.
const SECRET = process.env.RESEND_WEBHOOK_SECRET!;

/** A delivered ledger row with a known provider id. */
async function sentMessage(over: Parameters<typeof makeMessage>[1] = {}) {
  const { rest, welcome, cust, off } = await makeWelcomedOffer();
  const row = await makeMessage(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
    { status: 'sent', providerId: 're_known', sentAt: new Date('2026-07-22T10:00:00Z'), ...over }
  );
  return { rest, cust, row };
}

const rowById = (id: string) => findRow(message, id);

/** Posts an event, correctly signed unless told otherwise. */
async function post(payload: unknown, opts: Partial<Parameters<typeof signedRequest>[0]> = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const request = signedRequest({ secret: SECRET, body, ...opts });
  return POST({ request } as Parameters<typeof POST>[0]);
}

describe('signature verification', () => {
  beforeEach(resetDb);

  const event = { type: 'email.delivered', data: { email_id: 're_known' } };

  it('accepts a correctly signed event', async () => {
    await sentMessage();
    const response = await post(event);
    expect(response.status).toBe(200);
  });

  it('rejects an unsigned request', async () => {
    const request = new Request('https://test.local/api/resend', {
      method: 'POST',
      body: JSON.stringify(event)
    });
    await expect(POST({ request } as Parameters<typeof POST>[0])).rejects.toMatchObject({
      status: 401
    });
  });

  it('rejects a signature made with the wrong secret', async () => {
    const body = JSON.stringify(event);
    const request = signedRequest({ secret: 'whsec_d3Jvbmctc2VjcmV0LWZvci10ZXN0aW5nLTMy', body });
    await expect(POST({ request } as Parameters<typeof POST>[0])).rejects.toMatchObject({
      status: 401
    });
  });

  it('rejects a replayed event, however valid its signature', async () => {
    const stale = Math.floor(Date.now() / 1000) - 600;
    await expect(post(event, { timestamp: stale })).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a body altered after signing', async () => {
    const body = JSON.stringify(event);
    const request = signedRequest({ secret: SECRET, body });
    const tampered = new Request(request, {
      body: JSON.stringify({ ...event, data: { email_id: 're_someone_else' } })
    });
    await expect(POST({ request: tampered } as Parameters<typeof POST>[0])).rejects.toMatchObject({
      status: 401
    });
  });

  it('rejects a signed but malformed payload with 400, not 500', async () => {
    await expect(post('{not json')).rejects.toMatchObject({ status: 400 });
  });

  it('tolerates five minutes of clock skew either way, and no more', async () => {
    await sentMessage();
    const now = Math.floor(Date.now() / 1000);
    for (const offset of [-290, 290]) {
      expect((await post(event, { timestamp: now + offset })).status).toBe(200);
    }
    for (const offset of [-310, 310]) {
      await expect(post(event, { timestamp: now + offset })).rejects.toMatchObject({ status: 401 });
    }
  });

  it('accepts a secret configured without its whsec_ prefix', async () => {
    await sentMessage();
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET.slice('whsec_'.length) });
    expect((await post(event)).status).toBe(200);
  });

  it('accepts any one of several signatures, as Svix sends while a secret rotates', async () => {
    await sentMessage();
    const body = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const good = signSvix({ secret: SECRET, body, timestamp });
    const request = signedRequest({
      secret: SECRET,
      body,
      timestamp,
      // An unknown version and a stale v1 ahead of the good one.
      headers: { 'svix-signature': `v2,c29tZXRoaW5n v1,d3Jvbmc= ${good.signature}` }
    });
    expect((await POST({ request } as Parameters<typeof POST>[0])).status).toBe(200);
  });

  it.each([
    ['an altered id', { 'svix-id': 'msg_someone_elses' }],
    ['a signature with no version', { 'svix-signature': 'garbage' }],
    ['a timestamp that is not a number', { 'svix-timestamp': 'soon' }]
  ])('refuses %s with 401, never 500', async (_label, headers) => {
    const request = signedRequest({ secret: SECRET, body: JSON.stringify(event), headers });
    await expect(POST({ request } as Parameters<typeof POST>[0])).rejects.toMatchObject({
      status: 401
    });
  });

  it.each([
    ['unset', ''],
    ['not base64', 'whsec_!!!not base64!!!']
  ])('refuses everything while the secret is %s', async (_label, secret) => {
    setEnv({ RESEND_WEBHOOK_SECRET: secret });
    await expect(post(event)).rejects.toMatchObject({ status: 401 });
  });
});

describe('events it cannot correlate', () => {
  beforeEach(resetDb);

  it('acknowledges an event with no email id', async () => {
    // Operational mail is outside the ledger; it must answer 200 or Svix retries for hours.
    const response = await post({ type: 'email.delivered', data: {} });
    expect(response.status).toBe(200);
  });

  it('acknowledges an event for a provider id it has never seen', async () => {
    const response = await post({ type: 'email.delivered', data: { email_id: 're_unknown' } });
    expect(response.status).toBe(200);
  });
});

describe('email.delivered', () => {
  beforeEach(resetDb);

  it('records when the mailbox accepted it', async () => {
    const { row } = await sentMessage();
    await post({
      type: 'email.delivered',
      data: { email_id: 're_known', created_at: '2026-07-22T10:00:05.000Z' }
    });

    const after = await rowById(row.id);
    expect(after.deliveredAt).toEqual(new Date('2026-07-22T10:00:05.000Z'));
    // Status records what we did; delivery is a separate fact.
    expect(after.status).toBe('sent');
  });

  it('does not let a duplicate event move the timestamp', async () => {
    const { row } = await sentMessage();
    const first = {
      type: 'email.delivered',
      data: { email_id: 're_known', created_at: '2026-07-22T10:00:05.000Z' }
    };
    const later = {
      type: 'email.delivered',
      data: { email_id: 're_known', created_at: '2026-07-22T18:00:00.000Z' }
    };

    await post(first);
    await post(later);

    expect((await rowById(row.id)).deliveredAt).toEqual(new Date('2026-07-22T10:00:05.000Z'));
  });
});

describe('email.clicked', () => {
  beforeEach(resetDb);

  it('records the first click', async () => {
    const { row } = await sentMessage();
    await post({
      type: 'email.clicked',
      data: {
        email_id: 're_known',
        click: { link: 'https://test.local/offer/abc', timestamp: '2026-07-22T11:00:00.000Z' }
      }
    });

    expect((await rowById(row.id)).clickedAt).toEqual(new Date('2026-07-22T11:00:00.000Z'));
  });

  it('ignores a click on the unsubscribe link', async () => {
    const { row } = await sentMessage();
    await post({
      type: 'email.clicked',
      data: {
        email_id: 're_known',
        click: { link: 'https://test.local/unsubscribe?token=abc' }
      }
    });

    expect((await rowById(row.id)).clickedAt).toBeNull();
  });
});

describe('email.bounced and friends', () => {
  beforeEach(resetDb);

  it.each(['email.bounced', 'email.complained', 'email.failed'])(
    'turns a sent row into a failure on %s',
    async (type) => {
      const { row } = await sentMessage();
      await post({
        type,
        data: { email_id: 're_known', bounce: { type: 'Permanent', subType: 'General' } }
      });

      const after = await rowById(row.id);
      expect(after.status).toBe('failed');
      expect(after.error).toBe(`${type}: Permanent/General`);
    }
  );

  it('opts the guest out of email on a complaint, and only on a complaint', async () => {
    // Marked as spam: no later send may target them. A bounce is not consent.
    const { cust } = await sentMessage();
    await post({ type: 'email.bounced', data: { email_id: 're_known' } });
    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeNull();

    await post({ type: 'email.complained', data: { email_id: 're_known' } });
    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeInstanceOf(Date);
  });

  it('keeps the timestamps of what did happen', async () => {
    const { row } = await sentMessage({ deliveredAt: new Date('2026-07-22T10:00:05Z') });
    await post({ type: 'email.bounced', data: { email_id: 're_known' } });

    const after = await rowById(row.id);
    expect(after.status).toBe('failed');
    expect(after.sentAt).toEqual(new Date('2026-07-22T10:00:00Z'));
    expect(after.deliveredAt).toEqual(new Date('2026-07-22T10:00:05Z'));
  });

  it('caps a hostile bounce detail rather than storing it whole', async () => {
    const { row } = await sentMessage();
    await post({
      type: 'email.bounced',
      data: { email_id: 're_known', bounce: { type: 'x'.repeat(500) } }
    });

    expect((await rowById(row.id)).error!.length).toBe(200);
  });
});

describe('events it deliberately ignores', () => {
  beforeEach(resetDb);

  it.each(['email.sent', 'email.opened', 'email.delivery_delayed', 'email.something_new'])(
    'acknowledges %s without touching the row',
    async (type) => {
      // An unknown future type must not 500 and make Svix retry for hours.
      const { row } = await sentMessage();
      const before = await rowById(row.id);

      const response = await post({ type, data: { email_id: 're_known' } });

      expect(response.status).toBe(200);
      expect(await rowById(row.id)).toEqual(before);
    }
  );
});
