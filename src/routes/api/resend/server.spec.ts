import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { customer, message } from '#lib/server/db/schema.js';
import { resubscribe } from '#lib/server/email-subscription.js';
import { ago, HOUR, MINUTE } from '../../../tests/support/clock';
import { findRow } from '../../../tests/support/db';
import { setEnv, testEnv } from '../../../tests/support/env';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeMessage, makeWelcomedOffer } from '../../../tests/support/seed';
import { signSvix } from '../../../tests/support/svix-sign';
import { test } from '../../../tests/support/test';
import { POST } from './+server';

// The Resend webhook end to end: a real Request, the real signature check, the
// real ledger update. Signatures are minted independently with node:crypto.
// See docs/decisions.md, "The Resend webhook authenticates by its Svix signature".

const SECRET = testEnv.RESEND_WEBHOOK_SECRET;
const DELIVERED = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_known' } });
const now = () => Math.floor(Date.now() / 1000);

/** The Svix headers Resend would send with `body`. */
function signed(body: string, opts: { secret?: string; timestamp?: number } = {}) {
  const { id, timestamp, signature } = signSvix({ secret: SECRET, body, ...opts });
  return { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': signature };
}

/** Posts `body` with exactly `headers`. */
async function deliver(body: string, headers: Record<string, string> = {}) {
  const event = await routeEvent('/api/resend', {
    body,
    headers: { 'content-type': 'application/json', ...headers }
  });
  return settle(() => POST(event as unknown as Parameters<typeof POST>[0]));
}

/** Posts an event, correctly signed unless told otherwise. */
function post(payload: unknown, opts: Parameters<typeof signed>[1] = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return deliver(body, signed(body, opts));
}

/** A ledger row Resend accepted, under the provider id the events name. */
async function sentMessage(over: Parameters<typeof makeMessage>[1] = {}) {
  const { rest, welcome, cust, off } = await makeWelcomedOffer();
  const row = await makeMessage(
    { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id, offerId: off.id },
    { status: 'sent', providerId: 're_known', sentAt: new Date('2026-07-22T10:00:00Z'), ...over }
  );
  return { cust, row };
}

const rowOf = (row: { id: string }) => findRow(message, row.id);

describe('the signature check', () => {
  test.for<[string, () => ReturnType<typeof deliver>]>([
    ['an unsigned request', () => deliver(DELIVERED)],
    [
      'a signature made with another secret',
      () => deliver(DELIVERED, signed(DELIVERED, { secret: 'whsec_d3Jvbmctc2VjcmV0LWZvci10ZXN0' }))
    ],
    [
      'a body altered after signing',
      () => deliver(DELIVERED.replace('re_known', 're_someone_else'), signed(DELIVERED))
    ],
    [
      'an altered id',
      () => deliver(DELIVERED, { ...signed(DELIVERED), 'svix-id': 'msg_someone_elses' })
    ],
    [
      'a signature with no version',
      () => deliver(DELIVERED, { ...signed(DELIVERED), 'svix-signature': 'garbage' })
    ],
    [
      'a timestamp that is not a number',
      () => deliver(DELIVERED, { ...signed(DELIVERED), 'svix-timestamp': 'soon' })
    ],
    [
      'an unset secret',
      () => {
        setEnv({ RESEND_WEBHOOK_SECRET: '' });
        return post(DELIVERED);
      }
    ],
    [
      'a secret that is not base64',
      () => {
        setEnv({ RESEND_WEBHOOK_SECRET: 'whsec_!!!not base64!!!' });
        return post(DELIVERED);
      }
    ]
  ])('refuses %s with 401, never 500', async ([, send], { db: _db }) => {
    const { row } = await sentMessage();

    expect(await send()).toMatchObject({ kind: 'error', status: 401 });
    expect((await rowOf(row)).deliveredAt).toBeNull();
  });

  test('tolerates five minutes of clock skew either way, and refuses a replay past it', async ({
    db: _db
  }) => {
    await sentMessage();

    for (const offset of [-290, 290]) {
      expect(await post(DELIVERED, { timestamp: now() + offset }), String(offset)).toMatchObject({
        kind: 'response',
        status: 200
      });
    }
    // However valid its signature, an old event is a replay.
    for (const offset of [-310, 310, -600]) {
      expect(await post(DELIVERED, { timestamp: now() + offset }), String(offset)).toMatchObject({
        kind: 'error',
        status: 401
      });
    }
  });

  test('accepts a secret configured without its whsec_ prefix', async ({ db: _db }) => {
    await sentMessage();
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET.slice('whsec_'.length) });

    expect(await post(DELIVERED)).toMatchObject({ kind: 'response', status: 200 });
  });

  test('accepts any one of several signatures, as Svix sends while a secret rotates', async ({
    db: _db
  }) => {
    await sentMessage();
    const headers = signed(DELIVERED);
    // An unknown version and a stale v1 ahead of the good one.
    headers['svix-signature'] = `v2,c29tZXRoaW5n v1,d3Jvbmc= ${headers['svix-signature']}`;

    expect(await deliver(DELIVERED, headers)).toMatchObject({ kind: 'response', status: 200 });
  });

  test('refuses a signed but malformed payload with 400, not 500', async ({ db: _db }) => {
    expect(await post('{not json')).toMatchObject({ kind: 'error', status: 400 });
  });
});

describe('the events it records', () => {
  test('acknowledges what it cannot correlate, since Svix retries anything else for hours', async ({
    db: _db
  }) => {
    // Operational mail is outside the ledger.
    for (const data of [{}, { email_id: 're_unknown' }]) {
      expect(await post({ type: 'email.delivered', data })).toMatchObject({
        kind: 'response',
        status: 200
      });
    }
  });

  test('records the first delivery, which a duplicate event cannot move', async ({ db: _db }) => {
    const { row } = await sentMessage();
    const delivered = (at: string) => ({
      type: 'email.delivered',
      data: { email_id: 're_known', created_at: at }
    });

    await post(delivered('2026-07-22T10:00:05.000Z'));
    await post(delivered('2026-07-22T18:00:00.000Z'));

    // Status records what we did; delivery is a separate fact.
    expect(await rowOf(row)).toMatchObject({
      deliveredAt: new Date('2026-07-22T10:00:05.000Z'),
      status: 'sent'
    });
  });

  test('records the first click', async ({ db: _db }) => {
    const { row } = await sentMessage();

    await post({
      type: 'email.clicked',
      data: {
        email_id: 're_known',
        click: { link: 'https://test.local/go/abc', timestamp: '2026-07-22T11:00:00.000Z' }
      }
    });

    expect((await rowOf(row)).clickedAt).toEqual(new Date('2026-07-22T11:00:00.000Z'));
  });

  test('ignores a click on the unsubscribe link, which is not engagement', async ({ db: _db }) => {
    const { row } = await sentMessage();

    await post({
      type: 'email.clicked',
      data: { email_id: 're_known', click: { link: 'https://test.local/unsubscribe?token=abc' } }
    });

    expect((await rowOf(row)).clickedAt).toBeNull();
  });

  test('turns a bounce into a failure with its reason, keeping what did happen', async ({
    db: _db
  }) => {
    const { row } = await sentMessage({ deliveredAt: new Date('2026-07-22T10:00:05Z') });

    await post({
      type: 'email.bounced',
      data: { email_id: 're_known', bounce: { type: 'Permanent', subType: 'General' } }
    });

    expect(await rowOf(row)).toMatchObject({
      status: 'failed',
      error: 'email.bounced: Permanent/General',
      sentAt: new Date('2026-07-22T10:00:00Z'),
      deliveredAt: new Date('2026-07-22T10:00:05Z')
    });
    // A hostile detail is capped rather than stored whole.
    await post({
      type: 'email.failed',
      data: { email_id: 're_known', bounce: { type: 'x'.repeat(500) } }
    });
    expect((await rowOf(row)).error).toHaveLength(200);
  });

  test('opts the guest out of email on a complaint, and never on a bounce', async ({ db: _db }) => {
    // Marked as spam: no later send may target them. A bounce says nothing about
    // consent, and Resend suppresses the address itself.
    const { cust, row } = await sentMessage();

    await post({ type: 'email.bounced', data: { email_id: 're_known' } });
    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeNull();

    await post({ type: 'email.complained', data: { email_id: 're_known' } });
    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeInstanceOf(Date);
    expect(await rowOf(row)).toMatchObject({ status: 'failed', error: 'email.complained' });
  });

  // Svix redelivers an event it thinks we missed, and a signature replays for
  // five minutes: either way the complaint is the old one.
  test('leaves a guest who resubscribed since the complaint on the list when it arrives again', async ({
    db
  }) => {
    const { cust } = await sentMessage();
    // Consent an hour ago, the complaint a minute ago, the resubscribe now.
    await db
      .update(customer)
      .set({ emailConsentAt: ago(HOUR) })
      .where(eq(customer.id, cust.id));
    const complaint = {
      type: 'email.complained',
      created_at: ago(MINUTE).toISOString(),
      data: { email_id: 're_known' }
    };

    await post(complaint);
    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeInstanceOf(Date);

    await resubscribe(cust.unsubscribeToken);
    expect(await post(complaint)).toMatchObject({ kind: 'response', status: 200 });

    expect((await findRow(customer, cust.id)).emailOptedOutAt).toBeNull();
  });

  test('acknowledges the types it does not record without touching the row', async ({
    db: _db
  }) => {
    // An unknown future type must not 500 and make Svix retry for hours.
    const { row } = await sentMessage();
    const before = await rowOf(row);

    for (const type of ['email.opened', 'email.something_new']) {
      expect(await post({ type, data: { email_id: 're_known' } }), type).toMatchObject({
        kind: 'response',
        status: 200
      });
    }
    expect(await rowOf(row)).toEqual(before);
  });
});
