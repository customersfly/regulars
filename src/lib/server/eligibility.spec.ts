import { describe, expect } from 'vitest';
import { ago, DAY, ORIGIN } from '../../tests/support/clock';
import { messagesFor } from '../../tests/support/db';
import {
  makeBirthdayRestaurant,
  makeBroadcastInFlight,
  makeProgramme
} from '../../tests/support/scenes';
import { makeWelcomedOffer } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { runBirthdays } from './birthdays';
import { runDueBroadcasts } from './broadcast-drain';
import type { customer, restaurant } from './db/schema';
import { runSequence } from './sequence';

/**
 * Who is sent what, on which channel, by every job that sends on its own: the
 * same rules (`sending.ts`) asked of each trigger. Email is opt-out and SMS
 * opt-in, the two opt out independently, a paused restaurant or the demo sends
 * nothing, and a deployment without Twilio (every preview) mails as normal.
 */

type Insert<T extends { $inferInsert: unknown }> = Partial<T['$inferInsert']>;

interface Scene {
  /** What the send goes out on: the campaign's or stage's channel setting. */
  channels: string;
  customer: Insert<typeof customer>;
  restaurant?: Insert<typeof restaurant>;
}

interface Trigger {
  name: string;
  /** Seeds one guest the job owes a message, runs the job, and says who that guest was. */
  run: (scene: Scene) => Promise<string>;
}

// Noon in New York: inside every window the scenes below sit in.
const NOW = new Date('2026-07-22T16:00:00Z');

const TRIGGERS: Trigger[] = [
  {
    name: 'the hourly reminder',
    async run({ channels, customer, restaurant }) {
      const { cust } = await makeWelcomedOffer(
        { issuedAt: ago(4.5 * DAY, NOW) },
        restaurant,
        customer,
        { reminderChannels: channels }
      );
      await runSequence(ORIGIN, NOW);
      return cust.id;
    }
  },
  {
    name: 'the birthday run',
    async run({ channels, customer, restaurant }) {
      const b = await makeBirthdayRestaurant({ restaurant, campaign: { channels } });
      const guest = await b.celebrant(customer);
      // 10am in New York on the scene's birthday.
      await runBirthdays(ORIGIN, new Date('2026-07-30T14:00:00Z'));
      return guest.id;
    }
  },
  {
    name: 'the broadcast drain',
    async run({ channels, customer, restaurant }) {
      const { customers } = await makeBroadcastInFlight({ n: 1, channels, restaurant, customer });
      await runDueBroadcasts(ORIGIN);
      return customers[0].id;
    }
  },
  {
    name: 'the referral reward',
    async run({ channels, customer, restaurant }) {
      // Tokyo, where NOW is night, so the friend's own invite waits for the morning.
      const p = await makeProgramme({
        restaurant: { timezone: 'Asia/Tokyo', ...restaurant },
        referral: { channels },
        referrer: customer,
        now: NOW
      });
      await p.friendOf();
      await runSequence(ORIGIN, NOW);
      return p.referrer.id;
    }
  }
];

const CONSENTED = { smsConsentAt: new Date() };

const CASES: (Scene & { label: string; twilio?: false; sent: string[] })[] = [
  {
    label: 'mails and texts a guest who agreed to texts on a both-channel send',
    channels: 'both',
    customer: CONSENTED,
    sent: ['email', 'sms']
  },
  { label: 'texts alone on a text-only send', channels: 'sms', customer: CONSENTED, sent: ['sms'] },
  {
    label: 'mails alone on an email-only send, whoever agreed to texts',
    channels: 'email',
    customer: CONSENTED,
    sent: ['email']
  },
  {
    label: 'texts a guest who unsubscribed from email but agreed to texts',
    channels: 'both',
    customer: { ...CONSENTED, emailOptedOutAt: new Date() },
    sent: ['sms']
  },
  {
    label: 'only mails a guest who never agreed to texts',
    channels: 'both',
    customer: { smsConsentAt: null },
    sent: ['email']
  },
  {
    // Twilio's block list is the authority; the cached STOP keeps us from paying to rediscover it.
    label: 'only mails a guest who agreed to texts and has since replied STOP',
    channels: 'both',
    customer: { ...CONSENTED, smsOptedOutAt: new Date() },
    sent: ['email']
  },
  {
    label: 'sends nothing for a paused restaurant',
    channels: 'both',
    customer: CONSENTED,
    restaurant: { pausedAt: new Date() },
    sent: []
  },
  {
    label: 'sends nothing for the demo',
    channels: 'both',
    customer: CONSENTED,
    restaurant: { isDemo: true },
    sent: []
  },
  {
    label: 'only mails where Twilio is not configured',
    channels: 'both',
    customer: CONSENTED,
    twilio: false,
    sent: ['email']
  }
];

describe.each(TRIGGERS)('$name', (trigger) => {
  test.for(CASES)('$label', async (c, { email: _email, sms }) => {
    if (c.twilio === false) sms.isSmsConfigured.mockReturnValue(false);

    const guestId = await trigger.run(c);

    // Every row the guest has, in any state: a guest the job should not have
    // selected must leave no row at all, not a `skipped` one.
    const rows = (await messagesFor({ customerId: guestId }))
      .map((row) => `${row.channel}:${row.status}`)
      .sort();
    expect(rows).toEqual(c.sent.map((channel) => `${channel}:sent`));
  });
});
