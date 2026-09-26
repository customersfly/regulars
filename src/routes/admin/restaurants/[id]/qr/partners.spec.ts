import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../../../tests/support/db';
import {
  makeCustomer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../../../../tests/support/seed';
import { findPartner } from '$lib/server/partners';
import { actions, load } from './+page.server';

/**
 * The QR page's partner codes section: the list an admin reads and the three
 * actions that change it. The key is printed on a code, so what is pinned is
 * that it is checked on the way in, normalised once, and scoped to the
 * restaurant in the URL on the way out.
 */

function eventFor(id: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return {
    params: { id },
    url: new URL(`https://test.local/admin/restaurants/${id}/qr`),
    request: { formData: async () => form },
    platform: undefined
  } as unknown as Parameters<typeof load>[0] & Parameters<typeof actions.addPartner>[0];
}

type Loaded = {
  partners: {
    key: string;
    name: string;
    retired: boolean;
    url: string;
    signups: number;
    used: number;
    pdfReady: boolean;
  }[];
  direct: { signups: number; used: number };
};

type Failure = { status: number; data: { partnerMessage: string } };

describe('partner codes on the QR page', () => {
  beforeEach(resetDb);

  it('lists each partner with its code’s URL and the guests it brought', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    const barber = await makePartner(rest.id, { key: 'barber', name: 'Main Street Barber' });
    await makeCustomer(rest.id, { partnerId: barber.id });
    await makeCustomer(rest.id);

    const data = (await load(eventFor(rest.id))) as unknown as Loaded;

    expect(data.partners).toMatchObject([
      {
        key: 'barber',
        name: 'Main Street Barber',
        retired: false,
        url: `https://test.local/${rest.slug}/vip?via=barber`,
        signups: 1,
        used: 0,
        pdfReady: false
      }
    ]);
    expect(data.direct).toEqual({ signups: 1, used: 0 });
  });

  it('adds a partner with its key normalised', async () => {
    const rest = await makeRestaurant();

    const result = await actions.addPartner(
      eventFor(rest.id, { name: 'Main Street Barber', key: 'Main-Street' })
    );

    expect(result).toEqual({ partnerAdded: 'Main Street Barber' });
    expect((await findPartner(rest.id, 'main-street'))?.name).toBe('Main Street Barber');
  });

  it('refuses a malformed key, a missing name and a taken key, creating nothing', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'taken' });

    const malformed = (await actions.addPartner(
      eventFor(rest.id, { name: 'Gym', key: 'no spaces here' })
    )) as unknown as Failure;
    expect(malformed.status).toBe(400);
    expect(malformed.data.partnerMessage).toBeTruthy();
    expect(await findPartner(rest.id, 'no spaces here')).toBeUndefined();

    const nameless = (await actions.addPartner(
      eventFor(rest.id, { name: '  ', key: 'gym' })
    )) as unknown as Failure;
    expect(nameless.status).toBe(400);
    expect(await findPartner(rest.id, 'gym')).toBeUndefined();

    const taken = (await actions.addPartner(
      eventFor(rest.id, { name: 'Another', key: 'taken' })
    )) as unknown as Failure;
    expect(taken.status).toBe(409);
    expect(taken.data.partnerMessage).toMatch(/already has a partner code/);
  });

  it('retires and restores by key, inside this restaurant only', async () => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'gym' });
    await makePartner(mine.id, { key: 'barber', name: 'Main Street Barber' });

    const foreign = (await actions.retirePartner(
      eventFor(mine.id, { key: 'gym' })
    )) as unknown as Failure;
    expect(foreign.status).toBe(404);
    expect((await findPartner(theirs.id, 'gym'))?.retiredAt).toBeNull();

    expect(await actions.retirePartner(eventFor(mine.id, { key: 'barber' }))).toEqual({
      partnerRetired: 'Main Street Barber'
    });
    expect((await findPartner(mine.id, 'barber'))?.retiredAt).toBeInstanceOf(Date);

    expect(await actions.restorePartner(eventFor(mine.id, { key: 'barber' }))).toEqual({
      partnerRestored: 'Main Street Barber'
    });
    expect((await findPartner(mine.id, 'barber'))?.retiredAt).toBeNull();
  });
});
