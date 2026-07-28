import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import {
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeWelcome
} from '../../../tests/support/seed';
import { signedRequest } from '../../../tests/support/svix-sign';
import { message } from '$lib/server/db/schema';
import { POST } from './+server';

/**
 * The webhook, end to end: a real Request in, the real signature check, the
 * real ledger update. Signatures are minted independently with node:crypto.
 *
 * The secret is the one in .env.test, which the setup file loads before
 * anything here imports.
 */
const SECRET = process.env.RESEND_WEBHOOK_SECRET!;

/** A delivered ledger row with a known provider id. */
async function sentMessage(over: Parameters<typeof makeMessage>[1] = {}) {
  const rest = await makeRestaurant();
  const { campaign: welcome } = await makeWelcome(rest.id);
  const cust = await makeCustomer(rest.id);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  const row = await makeMessage(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
    { status: 'sent', providerId: 're_known', sentAt: new Date('2026-07-22T10:00:00Z'), ...over }
  );
  return { rest, cust, row };
}

async function rowById(id: string) {
  const db = await testDb();
  const [row] = await db.select().from(message).where(eq(message.id, id));
  return row;
}

/** Posts an event, correctly signed unless told otherwise. */
async function post(payload: unknown, opts: Parameters<typeof signedRequest>[0] extends never ? never : Partial<Parameters<typeof signedRequest>[0]> = {}) {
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
    // The timestamp is signed, so an old capture cannot be re-posted later.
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
});

describe('events it cannot correlate', () => {
  beforeEach(resetDb);

  it('acknowledges an event with no email id', async () => {
    // Operational mail — invites, sign-in codes, lead alerts — is deliberately
    // outside the ledger, so this is the ordinary case rather than a problem.
    // It must answer 200 or Svix retries for hours.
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
    // Status records what *we* did; delivery is a separate fact.
    expect(after.status).toBe('sent');
  });

  it('does not let a duplicate event move the timestamp', async () => {
    // Svix retries, so duplicates are expected rather than exceptional.
    const { row } = await sentMessage();
    const first = { type: 'email.delivered', data: { email_id: 're_known', created_at: '2026-07-22T10:00:05.000Z' } };
    const later = { type: 'email.delivered', data: { email_id: 're_known', created_at: '2026-07-22T18:00:00.000Z' } };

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
    // Every automated email carries one, and counting it as engagement would
    // make the review-request numbers say the opposite of what happened.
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
    'turns a delivered row into a failure on %s',
    async (type) => {
      // Resend accepting a message and the mailbox accepting it are different
      // facts, and this is the later, truer one.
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

  it('keeps the timestamps of what did happen', async () => {
    // Both the send and the delivery are real events; erasing them would lose
    // the sequence and, with it, the ability to tell a bounce from a send that
    // never left.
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
      // Open tracking is a different decision from delivery tracking, and an
      // unknown future type must not 500 and make Svix retry for hours.
      const { row } = await sentMessage();
      const before = await rowById(row.id);

      const response = await post({ type, data: { email_id: 're_known' } });

      expect(response.status).toBe(200);
      expect(await rowById(row.id)).toEqual(before);
    }
  );
});
