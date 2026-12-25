import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { setEnv } from '../../../tests/support/env.ts';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeRestaurant,
} from '../../../tests/support/rows.ts';
import { test } from '../../../tests/support/test.ts';
import { db } from '../db/index.ts';
import { customer, message } from '../db/schema.ts';
import { receiveResendWebhook } from './webhook.ts';

// Resend's events, signed as Resend signs them (Standard Webhooks: an HMAC over id, timestamp
// and body with the base64 key behind `whsec_`).

const KEY = Buffer.from('a-test-signing-key-for-webhooks!').toString('base64');
const SECRET = `whsec_${KEY}`;

function signed(event: object, secret = SECRET): [string, Headers] {
  const body = JSON.stringify(event);
  const id = `msg_${crypto.randomUUID()}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return [
    body,
    new Headers({
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': `v1,${signature}`,
    }),
  ];
}

const event = (type: string, emailId: string, extra: object = {}, createdAt = new Date()) => ({
  type,
  created_at: createdAt.toISOString(),
  data: { email_id: emailId, created_at: createdAt.toISOString(), tags: {}, ...extra },
});

async function sentRow(values: { consentAt?: Date } = {}) {
  const r = await makeRestaurant();
  const guest = await makeCustomer(r, values.consentAt ? { emailConsentAt: values.consentAt } : {});
  const row = await makeMessage(guest, await makeCampaign(r), { providerId: 're_123' });
  return { guest, row };
}

const statusOf = async (id: string) =>
  (await db().select().from(message).where(eq(message.id, id)))[0];
const optedOutAt = async (id: string) =>
  (await db().select().from(customer).where(eq(customer.id, id)))[0].emailOptedOutAt;

describe('the Resend webhook', () => {
  test('answers 401 to a bad signature or with no secret configured, and changes nothing', async ({
    db: _db,
  }) => {
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET });
    const { row } = await sentRow();
    const bounce = event('email.bounced', 're_123', {
      bounce: { type: 'Permanent', subType: 'General', message: '' },
    });

    expect(
      await receiveResendWebhook(
        ...signed(
          bounce,
          `whsec_${Buffer.from('another-key-entirely-0123456789!').toString('base64')}`,
        ),
      ),
    ).toBe(401);
    setEnv({ RESEND_WEBHOOK_SECRET: '' });
    expect(await receiveResendWebhook(...signed(bounce))).toBe(401);
    expect((await statusOf(row.id)).status).toBe('sent');
  });

  test('marks a bounced send failed, with the reason', async ({ db: _db }) => {
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET });
    const { row } = await sentRow();
    const bounce = event('email.bounced', 're_123', {
      bounce: { type: 'Permanent', subType: 'General', message: '' },
    });

    expect(await receiveResendWebhook(...signed(bounce))).toBe(200);
    expect(await statusOf(row.id)).toMatchObject({
      status: 'failed',
      error: 'bounced: Permanent/General',
    });
  });

  test('opts the guest out on a complaint only when it is newer than their consent', async ({
    db: _db,
  }) => {
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET });
    const consentAt = new Date('2026-06-01T12:00:00Z');
    const { guest } = await sentRow({ consentAt });

    // A redelivered complaint from before the guest resubscribed must not undo it.
    const old = event('email.complained', 're_123', {}, new Date('2026-05-01T12:00:00Z'));
    expect(await receiveResendWebhook(...signed(old))).toBe(200);
    expect(await optedOutAt(guest.id)).toBeNull();

    const fresh = event('email.complained', 're_123', {}, new Date('2026-06-02T12:00:00Z'));
    expect(await receiveResendWebhook(...signed(fresh))).toBe(200);
    expect(await optedOutAt(guest.id)).toEqual(new Date('2026-06-02T12:00:00Z'));
  });

  test('answers 200 for an id it does not know, and finds a row by its tag', async ({
    db: _db,
  }) => {
    setEnv({ RESEND_WEBHOOK_SECRET: SECRET });
    expect(
      await receiveResendWebhook(...signed(event('email.bounced', 're_unknown', { bounce: {} }))),
    ).toBe(200);

    const r = await makeRestaurant();
    const guest = await makeCustomer(r);
    const untracked = await makeMessage(guest, await makeCampaign(r), { providerId: null });
    const failed = event('email.failed', 're_lost', {
      failed: { reason: 'invalid recipient' },
      tags: { message_id: untracked.id },
    });
    expect(await receiveResendWebhook(...signed(failed))).toBe(200);
    expect((await statusOf(untracked.id)).status).toBe('failed');
  });
});
