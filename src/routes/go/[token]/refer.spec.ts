import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../tests/support/db';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeReferral,
  makeRestaurant,
  makeRun,
  makeWelcome
} from '../../../tests/support/seed';
import { rewardRunKey } from '$lib/server/referral-rewards';
import { load } from './+page.server';

// Who is offered the refer-a-friend button on their offer page, and what the payload may carry.

type Refer = { code: string; reward: string } | null;

const runLoad = (token: string) =>
  load({
    params: { token },
    request: new Request('https://app.test/go/' + token),
    getClientAddress: () => '203.0.113.9'
  } as unknown as Parameters<typeof load>[0]) as Promise<{ refer: Refer }>;

/** An in-store restaurant (so `/go` renders a page), its programme, and one guest's welcome offer. */
async function guestWith(
  opts: {
    rest?: Parameters<typeof makeRestaurant>[0];
    referral?: Parameters<typeof makeReferral>[1] | false;
    templates?: Parameters<typeof makeReferral>[2];
    partner?: boolean;
  } = {}
) {
  const rest = await makeRestaurant({ redemption: 'in-store', ...opts.rest });
  const { campaign: welcome } = await makeWelcome(rest.id);
  const referral =
    opts.referral === false
      ? null
      : (await makeReferral(rest.id, opts.referral, opts.templates)).campaign;
  const partner = opts.partner ? await makePartner(rest.id) : null;
  const cust = await makeCustomer(rest.id, { partnerId: partner?.id ?? null });
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, referral, cust, off };
}

describe('the refer-a-friend button on the offer page', () => {
  beforeEach(resetDb);

  it('hands a guest who joined at the restaurant their link and the reward', async () => {
    const { cust, off } = await guestWith();

    const { refer } = await runLoad(off.token);

    expect(refer).toEqual({ code: cust.referralCode, reward: '$5 off $15' });
  });

  it('keeps the offer token and the guest’s identity out of the payload', async () => {
    const { cust, off } = await guestWith();

    const payload = JSON.stringify(await runLoad(off.token));

    expect(payload).not.toContain(off.token);
    expect(payload).not.toContain(cust.id);
    expect(payload).not.toContain(cust.email);
  });

  it('offers nothing to a guest who joined through a partner code', async () => {
    const { off } = await guestWith({ partner: true });
    expect((await runLoad(off.token)).refer).toBeNull();
  });

  it('offers nothing while the programme is off, absent, or has no reward', async () => {
    const off1 = (await guestWith({ referral: { status: 'draft' } })).off;
    const off2 = (await guestWith({ referral: false })).off;
    const off3 = (await guestWith({ templates: [{ retiredAt: new Date() }] })).off;

    for (const off of [off1, off2, off3]) {
      expect((await runLoad(off.token)).refer).toBeNull();
    }
  });

  it('offers nothing on the demo, or at a paused restaurant', async () => {
    const demo = (await guestWith({ rest: { isDemo: true } })).off;
    const paused = (await guestWith({ rest: { pausedAt: new Date() } })).off;
    for (const off of [demo, paused]) expect((await runLoad(off.token)).refer).toBeNull();
  });

  it('stops offering once the guest has earned every reward they can', async () => {
    const { rest, referral, cust, off } = await guestWith({ referral: { rewardCap: 1 } });
    expect((await runLoad(off.token)).refer).not.toBeNull();

    const friend = await makeCustomer(rest.id, { referredByCustomerId: cust.id });
    await makeRun(referral!.id, { status: 'done', runKey: rewardRunKey(cust.id, friend.id) });

    expect((await runLoad(off.token)).refer).toBeNull();
  });
});
