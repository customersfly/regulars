import { describe, expect, it } from 'vitest';
import { segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import { referralInviteSms } from './referral-invite';
import { referralRewardSms } from './referral-reward';

// The two referral texts, on the same terms as every other: one segment, the
// restaurant's name and the STOP notice, on a production link and a preview one.

const CODE = 'a1b2c3d4e5f6';
const PROD_LINK = `https://customersfly.com/r/${CODE}`;
const PREVIEW_LINK = `https://pr-142-customersfly-com.pages.dev/r/${CODE}`;
const PROD_OFFER = `https://customersfly.com/go/${'a'.repeat(32)}`;
const PREVIEW_OFFER = `https://pr-142-customersfly-com.pages.dev/go/${'a'.repeat(32)}`;
const LONG_NAME = 'The Extraordinarily Long Restaurant Name Company Limited';
const LONG_OFFER = 'A completely free three course dinner for two including a bottle of wine';
const EM_DASH = '—';

describe('referralInviteSms', () => {
  const base = { restaurantName: 'Testaurant', reward: '$5 off $15', referralUrl: PROD_LINK };

  it('fits one segment and makes the whole promise when there is room', () => {
    const { body } = referralInviteSms(base);
    expect(segments(body)).toBe(1);
    expect(body).toContain('When a friend uses their welcome gift, you get $5 off $15:');
    expect(body).toContain(PROD_LINK);
    expect(body).toContain(STOP_NOTICE);
    expect(body.startsWith('Testaurant:')).toBe(true);
  });

  it('gives the promise up in steps, never the link or STOP', () => {
    for (const data of [
      { ...base, restaurantName: LONG_NAME },
      { ...base, referralUrl: PREVIEW_LINK },
      { ...base, restaurantName: LONG_NAME, referralUrl: PREVIEW_LINK, reward: LONG_OFFER }
    ]) {
      const { body } = referralInviteSms(data);
      expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
      expect(body).toContain(data.referralUrl);
      expect(body).toContain(STOP_NOTICE);
    }
  });

  it('never quotes a reward so long it reads as a second sentence', () => {
    const { body } = referralInviteSms({ ...base, reward: LONG_OFFER });
    expect(body).not.toContain(LONG_OFFER);
    expect(segments(body)).toBe(1);
  });

  it('folds a reward typed with characters GSM-7 lacks', () => {
    const { body } = referralInviteSms({ ...base, reward: `Free café crème ${EM_DASH} on us` });
    expect(body).not.toContain(EM_DASH);
    expect(segments(body)).toBe(1);
  });
});

describe('referralRewardSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    friendName: 'Alex Friend',
    offerDescription: '$5 off $15',
    promoCode: 'FRIEND5',
    offerUrl: PROD_OFFER
  };

  it('fits one segment and names the friend by first name only', () => {
    const { body } = referralRewardSms(base);
    expect(segments(body)).toBe(1);
    expect(body).toContain('Alex used their gift.');
    expect(body).not.toContain('Alex Friend');
    expect(body).toContain('$5 off $15');
    expect(body).toContain('Code: FRIEND5');
    expect(body).toContain(PROD_OFFER);
    expect(body).toContain(STOP_NOTICE);
  });

  it('says "a friend" when the friend has since left the list', () => {
    const { body } = referralRewardSms({ ...base, friendName: '' });
    expect(body).toContain('A friend used their gift.');
    expect(segments(body)).toBe(1);
  });

  it('gives the greeting and the description up before the code, the link or STOP', () => {
    const { body } = referralRewardSms({
      ...base,
      restaurantName: LONG_NAME,
      offerDescription: LONG_OFFER,
      offerUrl: PREVIEW_OFFER
    });
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
    expect(body).toContain('Code: FRIEND5');
    expect(body).toContain(PREVIEW_OFFER);
    expect(body).toContain(STOP_NOTICE);
  });
});

describe('the referral copy', () => {
  it('carries no em dash in either text', () => {
    const invite = referralInviteSms({
      restaurantName: 'Testaurant',
      reward: '$5 off $15',
      referralUrl: PROD_LINK
    });
    const reward = referralRewardSms({
      restaurantName: 'Testaurant',
      friendName: 'Alex',
      offerDescription: '$5 off $15',
      promoCode: null,
      offerUrl: PROD_OFFER
    });
    expect(invite.body + reward.body).not.toContain(EM_DASH);
  });
});
