import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  addGift,
  getCampaign,
  listCampaigns,
  listGifts,
  retireGift,
  restoreGift,
} from './campaigns.ts';

// The campaign screens' readers and the gift sets' rules.

const GIFT = { description: 'A free dessert', promoCode: 'sweet', orderingUrl: '' };

describe('gift sets', () => {
  test('holds five live welcome gifts at most, and never retires the last', async ({ db: _db }) => {
    const r = await makeRestaurant();
    const welcome = await makeCampaign(r);
    const first = await makeTemplate(r, { campaignId: welcome.id });
    for (let i = 0; i < 4; i++) expect(await addGift(r.id, welcome.id, GIFT)).toHaveProperty('id');
    expect(await addGift(r.id, welcome.id, GIFT)).toEqual({
      problems: [['form', 'A guest can choose from 5 gifts at most. Retire one first.']],
    });

    const gifts = await listGifts(r.id, welcome.id);
    for (const gift of gifts.slice(1)) {
      expect(await retireGift(r.id, gift.id)).toEqual({ retired: true });
    }
    expect(await retireGift(r.id, first.id)).toMatchObject({
      problems: [['form', expect.any(String)]],
    });
    expect(await restoreGift(r.id, gifts[1].id)).toEqual({ restored: true });
    expect((await listGifts(r.id, welcome.id)).map((g) => g.id)).toEqual([first.id, gifts[1].id]);
  });

  test('checks a gift’s code and link, and names library gifts', async ({ db: _db }) => {
    const r = await makeRestaurant();
    expect(
      await addGift(r.id, null, {
        description: '',
        promoCode: 'no spaces',
        orderingUrl: 'ftp://x',
      }),
    ).toEqual({
      problems: [
        ['name', 'Name this gift, so you can pick it out later.'],
        ['description', 'Describe the gift.'],
        ['promoCode', 'Use 2 to 16 letters, numbers or dashes, or leave it empty.'],
        ['orderingUrl', 'Use a full web address starting with https://, or leave it empty.'],
      ],
    });
  });
});

describe('reading campaigns', () => {
  test('lists every campaign with what was sent and used', async ({ db: _db }) => {
    const r = await makeRestaurant({ redemption: 'online' });
    const broadcast = await makeCampaign(r, { type: 'broadcast', status: 'sent' });
    const welcome = await makeCampaign(r);
    const guest = await makeCustomer(r);
    const issued = await makeOffer(guest, welcome, { clickedAt: new Date() });
    await makeMessage(guest, welcome, { offerId: issued.id });
    await makeMessage(guest, welcome, { offerId: issued.id, channel: 'sms', status: 'failed' });

    const list = await listCampaigns(r);
    expect(list.map((c) => c.id).sort()).toEqual([welcome.id, broadcast.id].sort());
    expect(list.find((c) => c.id === welcome.id)).toMatchObject({
      sent: 1,
      failed: 1,
      issued: 1,
      used: 1,
      rate: 1,
    });
    expect(await getCampaign(r, welcome.id)).toMatchObject({ clicked: 1, runs: [] });
    expect(await getCampaign(await makeRestaurant(), welcome.id)).toBeUndefined();
  });
});
