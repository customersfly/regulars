import { describe, expect } from 'vitest';
import { customer } from '#lib/server/db/schema.js';
import { findRow } from '../../../tests/support/db';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeCustomer, makeRestaurant } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import * as resubscribePage from '../resubscribe/+page.server';
import * as unsubscribePage from './+page.server';

// A guest's own say over the email list, by the token every marketing email
// carries: /unsubscribe and its mirror /resubscribe, the only way back onto
// the list. Opening either page only reads, since link scanners issue GETs;
// the confirming POST writes, and a replay changes nothing. Email only: texts
// are stopped by replying STOP, which Twilio enforces. See docs/decisions.md,
// "Re-subscribing needs proof of inbox ownership".

type Guest = typeof customer.$inferSelect;

const OPTED_OUT = new Date('2026-07-01T12:00:00Z');
const STALE_CONSENT = new Date('2026-01-01T00:00:00Z');

const FLOWS = [
  {
    route: '/unsubscribe',
    page: unsubscribePage,
    /** The opt-out a guest holds when this page is theirs to use. */
    from: null,
    /** What the confirmation leaves on their row. */
    leaves: (row: Guest) => expect(row.emailOptedOutAt).toBeInstanceOf(Date)
  },
  {
    route: '/resubscribe',
    page: resubscribePage,
    from: OPTED_OUT,
    // This click is the new opt-in, so consent is fresh.
    leaves: (row: Guest) => {
      expect(row.emailOptedOutAt).toBeNull();
      expect(row.emailConsentAt!.getTime()).toBeGreaterThan(STALE_CONSENT.getTime());
    }
  }
] as const;

type Flow = (typeof FLOWS)[number];

const pathOf = (flow: Flow, token?: string) =>
  token === undefined ? flow.route : `${flow.route}?token=${token}`;

/** Opening the link. */
async function open(flow: Flow, token?: string) {
  const event = await routeEvent(flow.route, { path: pathOf(flow, token) });
  return settle(() => flow.page.load(event as never));
}

/** The page's confirming POST; the token rides in the query string, never the body. */
async function confirm(flow: Flow, token?: string) {
  const event = await routeEvent(flow.route, { path: pathOf(flow, token), fields: {} });
  return settle(() => flow.page.actions.default(event as never));
}

async function guest(over: Parameters<typeof makeCustomer>[1] = {}) {
  const rest = await makeRestaurant({ name: 'Testaurant' });
  return makeCustomer(rest.id, { emailConsentAt: STALE_CONSENT, ...over });
}

const row = (cust: Guest) => findRow(customer, cust.id);

describe.each(FLOWS)('$route', (flow) => {
  test('opens without writing, and says where the guest stands', async ({ db: _db }) => {
    const cust = await guest({ emailOptedOutAt: flow.from });
    const done = await guest({ emailOptedOutAt: flow.from ? null : OPTED_OUT });

    expect(await open(flow, cust.unsubscribeToken)).toMatchObject({
      kind: 'data',
      data: { subscribed: flow.from === null, restaurantName: 'Testaurant' }
    });
    expect(await open(flow, done.unsubscribeToken)).toMatchObject({
      data: { subscribed: flow.from !== null }
    });
    expect(await row(cust)).toEqual(cust);
  });

  test('changes exactly the guest whose token it is', async ({ db: _db }) => {
    const cust = await guest({ emailOptedOutAt: flow.from });
    const bystander = await guest({ emailOptedOutAt: flow.from });

    expect(await confirm(flow, cust.unsubscribeToken)).toEqual({
      kind: 'data',
      status: 200,
      data: { done: true }
    });
    flow.leaves(await row(cust));
    expect(await row(bystander)).toEqual(bystander);
  });

  test('confirms an unknown or missing token like a real one, where the page 404s', async ({
    db: _db
  }) => {
    const cust = await guest({ emailOptedOutAt: flow.from });

    for (const token of ['no-such-token', undefined]) {
      expect(await open(flow, token), String(token)).toMatchObject({ kind: 'error', status: 404 });
      // The same success a real token gets, so the POST gives enumeration nothing.
      expect(await confirm(flow, token), String(token)).toMatchObject({ data: { done: true } });
    }
    expect(await row(cust)).toEqual(cust);
  });

  test('leaves the SMS channel alone', async ({ db: _db }) => {
    const cust = await guest({
      emailOptedOutAt: flow.from,
      smsConsentAt: new Date('2026-05-01T00:00:00Z'),
      smsOptedOutAt: new Date('2026-06-01T00:00:00Z')
    });

    await confirm(flow, cust.unsubscribeToken);

    expect(await row(cust)).toMatchObject({
      smsConsentAt: cust.smsConsentAt,
      smsOptedOutAt: cust.smsOptedOutAt
    });
  });
});

describe('a replayed confirmation', () => {
  test('keeps the first opt-out stamp, the record of when consent was withdrawn', async ({
    db: _db
  }) => {
    const cust = await guest({ emailOptedOutAt: OPTED_OUT });

    await confirm(FLOWS[0], cust.unsubscribeToken);

    expect((await row(cust)).emailOptedOutAt).toEqual(OPTED_OUT);
  });

  test('leaves a subscribed guest’s consent where it was', async ({ db: _db }) => {
    const cust = await guest();

    await confirm(FLOWS[1], cust.unsubscribeToken);

    expect(await row(cust)).toEqual(cust);
  });
});
