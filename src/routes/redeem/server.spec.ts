import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeCustomer,
  makeMember,
  makeOffer,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../tests/support/seed';
import { actions, load } from './+page.server';

/**
 * Who may redeem, which is the one authorization decision on this route and the
 * only one a membership lookup now answers.
 *
 * Driven through `load` and the `redeem` action directly, like the unsubscribe
 * spec: the decision lives in a private helper both call, so exercising them is
 * the only way to reach it. The action matters as much as the load — it is the
 * write, and a form action runs no parent load to lean on.
 */

// `role` is nullable on the user row — admins are inserted by hand, so an
// account with no role at all is a state this route has to survive.
type Actor = { id: string; role: string | null } | undefined;

function eventFor(code: string, user: Actor, form?: FormData) {
  return {
    url: new URL(`https://test.local/redeem?code=${encodeURIComponent(code)}`),
    locals: { user },
    cookies: { get: () => undefined },
    getClientAddress: () => '203.0.113.7',
    request: { formData: async () => form ?? new FormData() }
  };
}

// The generated PageServerLoad admits `void`, which this load never returns;
// narrowed so the assertions can read `.lookup` without a per-call cast.
const runLoad = (code: string, user: Actor) =>
  load(eventFor(code, user) as unknown as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;

function runRedeem(code: string, user: Actor) {
  const form = new FormData();
  form.set('code', code);
  return actions.redeem(
    eventFor(code, user, form) as unknown as Parameters<(typeof actions)['redeem']>[0]
  );
}

/** A real restaurant with one unredeemed offer on the books. */
async function offerAt(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  const { campaign } = await makeWelcome(rest.id);
  const cust = await makeCustomer(rest.id);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: campaign.id
  });
  return { rest, off };
}

/** SvelteKit signals refusal by throwing, so the refusals are caught, not returned. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('who may redeem an offer', () => {
  beforeEach(resetDb);

  it('lets staff redeem at the restaurant they belong to', async () => {
    const { rest, off } = await offerAt();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const page = await runLoad(off.code, staff);

    expect(page.lookup).toMatchObject({ status: 'valid' });
    expect(await runRedeem(off.code, staff)).toMatchObject({ redeemed: true });
  });

  it('refuses staff at a restaurant they do not belong to', async () => {
    // The membership lookup replacing a scalar comparison. A staff login is
    // one restaurant's shared counter credential, so reaching another's offer
    // is the thing this check exists to stop.
    const mine = await makeRestaurant();
    const theirs = await offerAt();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, mine.id);

    expect((await thrownBy(() => runLoad(theirs.off.code, staff)))?.status).toBe(403);
    // And on the write, not only the read — a POST runs no parent load.
    expect((await thrownBy(() => runRedeem(theirs.off.code, staff)))?.status).toBe(403);
  });

  it('refuses a staff account holding no membership at all', async () => {
    // The state a half-made credential leaves behind. It fails closed.
    const { off } = await offerAt();
    const staff = await makeUser({ role: 'staff' });

    expect((await thrownBy(() => runLoad(off.code, staff)))?.status).toBe(403);
  });

  it('refuses an owner, even at their own restaurant', async () => {
    // Deliberate: the owner's view is read-only, and redemption is the one
    // write that moves the revenue their dashboard reports.
    const { rest, off } = await offerAt();
    const owner = await makeUser({ role: 'owner' });
    await makeMember(owner.id, rest.id);

    expect((await thrownBy(() => runLoad(off.code, owner)))?.status).toBe(403);
  });

  it('lets a CustomersFly admin redeem anywhere, with no membership', async () => {
    const { off } = await offerAt();
    const admin = await makeUser({ role: 'admin' });

    expect((await runLoad(off.code, admin)).lookup).toMatchObject({ status: 'valid' });
  });

  it('sends a signed-out device to log in and come back to the code', async () => {
    const { off } = await offerAt();

    const thrown = await thrownBy(() => runLoad(off.code, undefined));

    expect(thrown?.status).toBe(302);
    // The scanned code survives the round trip, so the phone lands back on it.
    expect(thrown?.location).toContain(encodeURIComponent(off.code));
  });

  it('leaves the demo restaurant open to anyone', async () => {
    // Playing the staff role without an account is the point of the
    // walkthrough (functional spec §8).
    const { off } = await offerAt({ isDemo: true });

    expect((await runLoad(off.code, undefined)).lookup).toMatchObject({ status: 'valid' });
  });
});
