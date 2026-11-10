import { describe, expect } from 'vitest';
import { routeEvent, settle } from '../../../../../tests/support/requests';
import { makeCustomer, makeRestaurant, makeWelcomedOffer } from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
import { GET as customersCsv } from './customers/export/+server';
import { GET as offersCsv } from './offers/export/+server';

/** Each export's handler, typed to take whatever event its route builds. */
const EXPORTS: Record<
  'customers' | 'offers',
  { route: string; GET: (event: never) => Response | Promise<Response> }
> = {
  customers: { route: '/admin/restaurants/[id]/customers/export', GET: customersCsv },
  offers: { route: '/admin/restaurants/[id]/offers/export', GET: offersCsv }
};

async function download(admin: unknown, which: keyof typeof EXPORTS, id: string) {
  const { route, GET } = EXPORTS[which];
  const event = await routeEvent(route, { user: admin, params: { id } });
  return settle(() => GET(event as never));
}

async function bodyOf(outcome: Awaited<ReturnType<typeof download>>) {
  if (outcome.kind !== 'response') throw new Error(`expected a response, got ${outcome.kind}`);
  return {
    disposition: outcome.response.headers.get('content-disposition'),
    text: await outcome.response.text()
  };
}

describe('the admin CSV exports', () => {
  test('downloads this restaurant’s guests alone, named after its slug', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeCustomer(rest.id, { name: 'Ada Lovelace' });
    await makeCustomer((await makeRestaurant()).id, { name: 'Somebody Else' });

    const { disposition, text } = await bodyOf(await download(admin, 'customers', rest.id));

    expect(disposition).toBe(`attachment; filename="customersfly-${rest.slug}-customers.csv"`);
    expect(text).toContain('Ada Lovelace');
    expect(text).not.toContain('Somebody Else');
  });

  // Regression, 7497fdc1: the unit specs all pass a literal zone, so only this
  // route decides whose it is. Hardcoding UTC is how the off-by-a-day shipped.
  test('prints the offers in the restaurant’s own time zone, from its row', async ({ admin }) => {
    // Neither UTC nor `makeRestaurant`'s New York default, so a route that
    // hard-codes either one prints the wrong day.
    const { rest } = await makeWelcomedOffer(
      {
        issuedAt: new Date('2026-08-08T00:00:00Z'), // noon Aug 8 in Auckland
        clickedAt: new Date('2026-08-15T12:30:00Z') // 00:30 on Aug 16 in Auckland
      },
      { timezone: 'Pacific/Auckland' }
    );

    const { text } = await bodyOf(await download(admin, 'offers', rest.id));

    // Just past midnight in Auckland is still Aug 15 in UTC and in New York.
    expect(text).toContain('2026-08-16 00:30:00');
    expect(text).not.toContain('2026-08-15');
  });

  test.for(Object.keys(EXPORTS) as (keyof typeof EXPORTS)[])(
    'refuses the demo restaurant’s %s',
    async (which, { admin }) => {
      const demo = await makeRestaurant({ isDemo: true });

      expect(await download(admin, which, demo.id)).toMatchObject({ kind: 'error', status: 403 });
    }
  );
});
