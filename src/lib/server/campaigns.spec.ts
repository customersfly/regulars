import { sql } from 'drizzle-orm';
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
import { db } from './db/index.ts';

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

  // One connection cannot race itself, so this reads the row lock each change leaves on the set.
  test('locks the set for every change that counts it, so two at once take turns', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    const birthday = await makeCampaign(r, { type: 'birthday' });
    const first = await makeTemplate(r, { campaignId: birthday.id });
    const second = await makeTemplate(r, { campaignId: birthday.id });
    const lockedBy = async () => {
      const [row] = await db().execute<{ xmax: string }>(
        sql`select xmax::text as xmax from campaign where id = ${birthday.id}`,
        'objects',
      );
      return row.xmax;
    };

    for (const change of [
      () => retireGift(r.id, second.id),
      () => retireGift(r.id, first.id),
      () => restoreGift(r.id, second.id),
      () => addGift(r.id, birthday.id, GIFT),
    ]) {
      const before = await lockedBy();
      await change();
      expect(await lockedBy()).not.toBe(before);
    }
    expect((await listGifts(r.id, birthday.id)).map((g) => g.id)).toEqual([first.id]);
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
