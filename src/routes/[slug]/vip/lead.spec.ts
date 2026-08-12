import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { emailSpy, resetProviders } from '../../../tests/support/providers';
import { makeRestaurant, makeWelcome } from '../../../tests/support/seed';
import type { EmailMessage } from '$lib/server/email/resend';
import { demoLead } from '$lib/server/db/schema';
import { actions } from './+page.server';

vi.mock('$lib/server/email/resend', async () =>
  (await import('../../../tests/support/providers')).emailMock()
);
vi.mock('$lib/server/sms/twilio', async () =>
  (await import('../../../tests/support/providers')).smsMock()
);

/**
 * Sales-lead capture off the demo signup ("I run a restaurant — tell me about
 * CustomersFly").
 *
 * The rules under test: one row per email, insert-only — a conflict never
 * backfills the phone, so rows predating collection stay null; the phone is
 * stored E.164-normalized, not as typed; and the notification is keyed on
 * `notifiedAt`, so a lead whose first notification failed is retried from the
 * *stored* row, which may carry no phone.
 *
 * No `$env/dynamic/private` mock: it proxies process.env under Vitest, and
 * .env.test already sets LEAD_NOTIFY_EMAIL.
 */

/** The notify address from .env.test. */
const NOTIFY = 'leads@test.local';

/** What the guest types; stored it must become +12125552368. */
const RAW_PHONE = '(212) 555-2368';
const E164_PHONE = '+12125552368';

async function demoRestaurant() {
  const rest = await makeRestaurant({ isDemo: true });
  await makeWelcome(rest.id);
  return rest;
}

function signUp(slug: string, over: Record<string, string> = {}) {
  const form = new FormData();
  form.set('firstName', 'Dana');
  form.set('email', 'dana@restaurant.test');
  form.set('phone', RAW_PHONE);
  form.set('consent', 'on');
  for (const [key, value] of Object.entries(over)) form.set(key, value);

  return actions.default({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip`),
    request: { formData: async () => form },
    getClientAddress: () => '203.0.113.7',
    cookies: { set: () => {}, get: () => undefined }
  } as unknown as Parameters<(typeof actions)['default']>[0]);
}

async function leadRows() {
  const db = await testDb();
  return db.select().from(demoLead);
}

/** Every send addressed to the notify list, as [recipients, message] pairs. */
async function notifications(): Promise<EmailMessage[]> {
  const { sendEmail } = await emailSpy();
  return sendEmail.mock.calls
    .filter((call) => String(call[0]).includes(NOTIFY))
    .map((call) => call[1] as EmailMessage);
}

describe('demo lead capture', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('stores the phone E.164-normalized on a new lead', async () => {
    const rest = await demoRestaurant();
    await signUp(rest.slug, { lead: 'on' });

    const rows = await leadRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Dana');
    expect(rows[0].phone).toBe(E164_PHONE);
    expect(rows[0].notifiedAt).not.toBeNull();
  });

  it('notifies with the phone dialable from the inbox', async () => {
    const rest = await demoRestaurant();
    await signUp(rest.slug, { lead: 'on' });

    const sent = await notifications();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`Phone: ${E164_PHONE}`);
    expect(sent[0].html).toContain(`tel:${E164_PHONE}`);
  });

  it('never backfills a phone onto an existing lead', async () => {
    const rest = await demoRestaurant();
    const db = await testDb();
    await db
      .insert(demoLead)
      .values({ name: 'Dana', email: 'dana@restaurant.test', notifiedAt: new Date() });

    await signUp(rest.slug, { lead: 'on' });

    const rows = await leadRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].phone).toBeNull();
    // Already notified — the resubmission must not mail the team again.
    expect(await notifications()).toHaveLength(0);
  });

  it('retries a failed notification from the stored row, not the form', async () => {
    // A pre-collection lead whose first notification never went out: the retry
    // must reflect what the row holds (no phone), not what this submit typed.
    const rest = await demoRestaurant();
    const db = await testDb();
    await db.insert(demoLead).values({ name: 'Dana', email: 'dana@restaurant.test' });

    await signUp(rest.slug, { lead: 'on' });

    const sent = await notifications();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).not.toContain('Phone');
    const [row] = await leadRows();
    expect(row.phone).toBeNull();
    expect(row.notifiedAt).not.toBeNull();
  });

  it('captures nothing without the tick', async () => {
    const rest = await demoRestaurant();
    await signUp(rest.slug);
    expect(await leadRows()).toHaveLength(0);
  });

  it('ignores the tick on a real restaurant, where the box never renders', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await signUp(rest.slug, { lead: 'on' });
    expect(await leadRows()).toHaveLength(0);
  });
});
