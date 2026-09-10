import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { campaign, offerTemplate } from '$lib/server/db/schema';
import { ensureWelcomeCampaign, findPartnerCampaign } from '$lib/server/offers';
import { resetDb } from '../../../../../tests/support/db';
import { makePartner, makeRestaurant } from '../../../../../tests/support/seed';
import { actions, load } from './+page.server';

/**
 * The page's own load. Its declared return type is SvelteKit's widened
 * `void | …` union, which no assertion can narrow — so the awaited value is
 * cast to what the function actually returns.
 */
type LoadedPage = {
  partners: Array<{
    key: string;
    name: string;
    url: string;
    qr: string;
    totals: { issued: number; clicked: number; redeemed: number; rate: number | null };
  }>;
  welcomeDescription: string | null;
};

/**
 * Creating and retiring a partner sign — the admin half of the feature.
 *
 * Authorization is the `/admin` guard in hooks, so what this pins is the rules
 * that make a printed sign safe: an address that is a legal URL segment, one
 * sign per address, and a switch that retires a partnership without killing a
 * code already hanging in a window (decisions.md §52).
 */

const ORIGIN = 'https://test.local';

function eventFor(id: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return {
    params: { id },
    request: { formData: async () => form },
    url: new URL(`${ORIGIN}/admin/restaurants/${id}/partners`)
  } as unknown as Parameters<typeof actions.create>[0];
}

/** A `fail()` return, which is a value rather than a throw. */
type Failure = { status: number; data: Record<string, unknown> };

/** A restaurant with a welcome offer, which is what a sign hands out. */
async function restaurantWithOffer() {
  const rest = await makeRestaurant();
  await ensureWelcomeCampaign(rest.id, {
    description: 'A free starter on your next visit',
    channels: 'both'
  });
  return rest;
}

const VALID = {
  name: 'Main Street Barber',
  key: 'main-street-barber',
  description: 'A free coffee on your next visit'
};

describe('creating a sign', () => {
  beforeEach(resetDb);

  it('creates it live, with its own offer', async () => {
    const rest = await restaurantWithOffer();

    const result = await actions.create(eventFor(rest.id, { ...VALID, promoCode: 'barber' }));

    expect(result).toEqual({ created: 'Main Street Barber' });
    expect(await findPartnerCampaign(rest.id, 'main-street-barber')).toMatchObject({
      name: 'Main Street Barber',
      description: 'A free coffee on your next visit',
      // Upper-cased by the shared parser, exactly as the welcome offer's is.
      promoCode: 'BARBER',
      status: 'active'
    });
  });

  it('copies the restaurant’s own channels, rather than deciding for the owner', async () => {
    const rest = await restaurantWithOffer();

    await actions.create(eventFor(rest.id, VALID));

    expect((await findPartnerCampaign(rest.id, 'main-street-barber'))?.channels).toBe('both');
  });

  it('refuses an address that is not a usable URL segment', async () => {
    const rest = await restaurantWithOffer();

    const result = (await actions.create(
      eventFor(rest.id, { ...VALID, key: 'Main Street Barber!' })
    )) as unknown as Failure;

    expect(result.status).toBe(400);
    expect(await findPartnerCampaign(rest.id, 'Main Street Barber!')).toBeUndefined();
  });

  it('refuses a name or an offer left empty', async () => {
    const rest = await restaurantWithOffer();

    const noName = (await actions.create(
      eventFor(rest.id, { ...VALID, name: '' })
    )) as unknown as Failure;
    const noOffer = (await actions.create(
      eventFor(rest.id, { ...VALID, description: '' })
    )) as unknown as Failure;

    expect(noName.status).toBe(400);
    expect(noOffer.status).toBe(400);
    expect(await db.select().from(campaign).where(eq(campaign.type, 'partner'))).toHaveLength(0);
  });

  it('refuses an address this restaurant already uses, and leaves no orphan template', async () => {
    // The alternative repoints a code already printed and hanging in a window.
    const rest = await restaurantWithOffer();
    await actions.create(eventFor(rest.id, VALID));
    const templatesBefore = await db.select().from(offerTemplate);

    const result = (await actions.create(
      eventFor(rest.id, { ...VALID, name: 'Someone Else' })
    )) as unknown as Failure;

    expect(result.status).toBe(409);
    expect(await db.select().from(offerTemplate)).toHaveLength(templatesBefore.length);
    expect((await findPartnerCampaign(rest.id, 'main-street-barber'))?.name).toBe(
      'Main Street Barber'
    );
  });

  it('refuses to hang a sign on a restaurant with no welcome offer', async () => {
    const rest = await makeRestaurant();

    const result = (await actions.create(eventFor(rest.id, VALID))) as unknown as Failure;

    expect(result.status).toBe(400);
  });
});

describe('retiring a sign', () => {
  beforeEach(resetDb);

  it('switches it off without deleting it, so the printed code still works', async () => {
    const rest = await restaurantWithOffer();
    await makePartner(rest.id, { key: 'main-street-barber', name: 'Main Street Barber' });

    const result = await actions.toggle(eventFor(rest.id, { key: 'main-street-barber' }));

    expect(result).toMatchObject({ toggled: 'Main Street Barber', active: false });
    // Still there, and still findable: the signup route needs the row to know
    // where to send the guest standing in front of the sign.
    expect((await findPartnerCampaign(rest.id, 'main-street-barber'))?.status).toBe('draft');
  });

  it('switches it back on', async () => {
    const rest = await restaurantWithOffer();
    await makePartner(rest.id, { key: 'aaa', status: 'draft' });

    expect(await actions.toggle(eventFor(rest.id, { key: 'aaa' }))).toMatchObject({ active: true });
  });

  it('refuses an address that names no sign', async () => {
    const rest = await restaurantWithOffer();

    const result = (await actions.toggle(
      eventFor(rest.id, { key: 'nobody' })
    )) as unknown as Failure;

    expect(result.status).toBe(404);
  });

  it('never reaches another restaurant’s sign on the same address', async () => {
    const mine = await restaurantWithOffer();
    const theirs = await restaurantWithOffer();
    await makePartner(mine.id, { key: 'shared' });
    await makePartner(theirs.id, { key: 'shared' });

    await actions.toggle(eventFor(mine.id, { key: 'shared' }));

    expect((await findPartnerCampaign(theirs.id, 'shared'))?.status).toBe('active');
  });
});

describe('the page', () => {
  beforeEach(resetDb);

  it('carries each sign with its own address and figures', async () => {
    const rest = await restaurantWithOffer();
    await makePartner(rest.id, { key: 'main-street-barber', name: 'Main Street Barber' });

    const data = (await load(eventFor(rest.id) as never)) as LoadedPage;

    expect(data.partners).toHaveLength(1);
    expect(data.partners[0]).toMatchObject({
      key: 'main-street-barber',
      name: 'Main Street Barber',
      url: `${ORIGIN}/${rest.slug}/vip/main-street-barber`
    });
    // Nothing issued yet: no rate rather than a zero one.
    expect(data.partners[0].totals).toMatchObject({ issued: 0, rate: null });
    // The QR encodes the sign's own page, which is the whole point of it.
    expect(data.partners[0].qr).toContain('<svg');
  });

  it('offers the restaurant’s welcome offer as the starting wording', async () => {
    const rest = await restaurantWithOffer();

    const data = (await load(eventFor(rest.id) as never)) as LoadedPage;

    expect(data.welcomeDescription).toBe('A free starter on your next visit');
  });

  it('says there is nothing to hand out when the restaurant has no welcome offer', async () => {
    const rest = await makeRestaurant();

    const data = (await load(eventFor(rest.id) as never)) as LoadedPage;

    expect(data.welcomeDescription).toBeNull();
    expect(data.partners).toEqual([]);
  });
});
