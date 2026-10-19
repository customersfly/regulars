import type {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  restaurant
} from '#lib/server/db/schema.js';
import { rewardRunKey } from '#lib/server/referral-rewards.js';
import { ago, DAY, HOUR } from './clock';
import {
  makeAutomation,
  makeBroadcast,
  makeCohort,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeReferral,
  makeRestaurant,
  makeRun,
  makeTemplate,
  makeWelcome,
  makeWelcomedOffer
} from './seed';

/**
 * Scenes for the sending specs: a restaurant, its campaign and the guests a
 * job would act on, built once here rather than per spec. Each returns its
 * rows and takes the overrides a caller varies.
 */

type Insert<T extends { $inferInsert: unknown }> = Partial<T['$inferInsert']>;
type OfferOver = Parameters<typeof makeOffer>[1];

/**
 * A referral programme: a restaurant (in store, so a redemption is what counts
 * as using a gift), its welcome campaign, the programme and a referrer.
 * `friendOf` adds a friend who joined through the referrer's link, holding a
 * welcome offer used half a day before `now`.
 */
export async function makeProgramme(
  opts: {
    restaurant?: Insert<typeof restaurant>;
    referral?: Insert<typeof campaign>;
    referrer?: Insert<typeof customer>;
    /** What "half a day ago" is measured from: the `now` the spec passes the job. */
    now?: Date;
  } = {}
) {
  const now = opts.now ?? new Date();
  const rest = await makeRestaurant({ redemption: 'in-store', ...opts.restaurant });
  const { campaign: welcome } = await makeWelcome(rest.id);
  const { campaign: referral, template } = await makeReferral(rest.id, opts.referral);
  const referrer = await makeCustomer(rest.id, { name: 'Rita Referrer', ...opts.referrer });

  async function friendOf(
    offerOver: OfferOver = { redeemedAt: ago(12 * HOUR, now) },
    custOver: Insert<typeof customer> = {}
  ) {
    const friend = await makeCustomer(rest.id, {
      name: 'Alex Friend',
      referredByCustomerId: referrer.id,
      ...custOver
    });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: friend.id, campaignId: welcome.id },
      { issuedAt: ago(3 * DAY, now), ...offerOver }
    );
    return { friend, off };
  }

  return { rest, welcome, referral, template, referrer, friendOf };
}

/**
 * A broadcast in the middle of sending: status `sending`, a live run, and `n`
 * guests who agreed to texts as well as email. `offerDrop` attaches a library
 * template, so each recipient is issued an offer.
 */
export async function makeBroadcastInFlight(opts: {
  n: number;
  channels?: string;
  offerDrop?: boolean;
  restaurant?: Insert<typeof restaurant>;
  customer?: Insert<typeof customer>;
  broadcast?: Insert<typeof campaign>;
}) {
  const rest = await makeRestaurant(opts.restaurant);
  const template = opts.offerDrop ? await makeTemplate(rest.id) : null;
  const broadcast = await makeBroadcast(rest.id, {
    status: 'sending',
    channels: opts.channels ?? 'email',
    smsBody: 'Half price wings tonight.',
    templateId: template?.id ?? null,
    ...opts.broadcast
  });
  const { customers } = await makeCohort(
    { restaurantId: rest.id },
    { n: opts.n, customer: { smsConsentAt: new Date(), ...opts.customer } }
  );
  // After the guests: the run's start is where its audience is frozen.
  const run = await makeRun(broadcast.id, { plannedRecipients: opts.n });
  return { rest, broadcast, run, customers, template };
}

/** Which send failed: a stage about an offer, or the first message of a campaign. */
export type FailedKind =
  | 'welcome'
  | 'reminder'
  | 'review-request'
  | 'referral-invite'
  | 'referral-reward'
  | 'birthday'
  | 'broadcast';

interface FailedSendOptions {
  restaurant?: Insert<typeof restaurant>;
  customer?: Insert<typeof customer>;
  /** The campaign the row is ledgered under. */
  campaign?: Insert<typeof campaign>;
  offer?: OfferOver;
  /** The run, for the sends that carry one (a broadcast, a birthday, a reward). */
  run?: Insert<typeof campaignRun>;
  message?: Insert<typeof message>;
}

/**
 * A failed send on the retry worklist, with everything behind it that a retry
 * re-checks: the campaign, the offer (used, for the stages that follow a
 * visit), and a run for the sends that carry one. A text goes to a guest who
 * agreed to texts. Nothing blocks the retry unless the overrides say so.
 */
export async function makeFailedSend(
  kind: FailedKind,
  channel: 'email' | 'sms' = 'email',
  opts: FailedSendOptions = {}
) {
  const custOver = {
    ...(channel === 'sms' ? { smsConsentAt: new Date() } : {}),
    ...opts.customer
  };
  const scene = await failedScene(kind, custOver, opts);
  const { rest, cust, campaignId, off, run } = scene;
  const row = await makeMessage(
    {
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId,
      offerId: off?.id ?? null,
      runId: run?.id ?? null,
      recipient: channel === 'sms' ? cust.phone : cust.email
    },
    {
      channel,
      kind:
        kind === 'reminder' || kind === 'review-request' || kind === 'referral-invite'
          ? kind
          : 'initial',
      status: 'failed',
      error: 'connection reset',
      ...opts.message
    }
  );
  return { ...scene, row };
}

interface FailedScene {
  rest: typeof restaurant.$inferSelect;
  cust: typeof customer.$inferSelect;
  /** The campaign the row is ledgered under. */
  campaignId: string;
  off: (typeof offer.$inferSelect & { items: unknown[] }) | null;
  run: typeof campaignRun.$inferSelect | null;
  /** The friend a reward names. */
  friend?: typeof customer.$inferSelect;
}

async function failedScene(
  kind: FailedKind,
  custOver: Insert<typeof customer>,
  opts: FailedSendOptions
): Promise<FailedScene> {
  switch (kind) {
    case 'welcome':
    case 'reminder':
    case 'review-request': {
      // A review request follows a visit; the others chase one.
      const used = kind === 'review-request' ? { clickedAt: new Date() } : {};
      const s = await makeWelcomedOffer(
        { ...used, ...opts.offer },
        opts.restaurant,
        custOver,
        opts.campaign
      );
      return { rest: s.rest, cust: s.cust, campaignId: s.welcome.id, off: s.off, run: null };
    }
    case 'referral-invite': {
      // About the guest's used welcome offer, ledgered under the programme.
      const p = await makeProgramme({
        restaurant: opts.restaurant,
        referral: opts.campaign,
        referrer: custOver
      });
      const off = await makeOffer(
        { restaurantId: p.rest.id, customerId: p.referrer.id, campaignId: p.welcome.id },
        { redeemedAt: new Date(), ...opts.offer }
      );
      return { rest: p.rest, cust: p.referrer, campaignId: p.referral.id, off, run: null };
    }
    case 'referral-reward': {
      // A run of one, keyed on the friend, with the reward offer behind it.
      const p = await makeProgramme({
        restaurant: opts.restaurant,
        referral: opts.campaign,
        referrer: custOver
      });
      const friend = await makeCustomer(p.rest.id, {
        name: 'Alex Friend',
        referredByCustomerId: p.referrer.id
      });
      const run = await makeRun(p.referral.id, {
        status: 'done',
        plannedRecipients: 1,
        runKey: rewardRunKey(p.referrer.id, friend.id),
        ...opts.run
      });
      const off = await makeOffer(
        {
          restaurantId: p.rest.id,
          customerId: p.referrer.id,
          campaignId: p.referral.id,
          runId: run.id
        },
        opts.offer
      );
      return { rest: p.rest, cust: p.referrer, campaignId: p.referral.id, off, run, friend };
    }
    case 'birthday': {
      const b = await makeBirthdayRestaurant({
        restaurant: opts.restaurant,
        campaign: opts.campaign
      });
      const cust = await b.celebrant(custOver);
      const run = await makeRun(b.campaign.id, {
        status: 'done',
        runKey: '2026-07-30',
        ...opts.run
      });
      const off = await makeOffer(
        { restaurantId: b.rest.id, customerId: cust.id, campaignId: b.campaign.id, runId: run.id },
        opts.offer
      );
      return { rest: b.rest, cust, campaignId: b.campaign.id, off, run };
    }
    case 'broadcast': {
      // An announcement that finished sending: no offer, its copy frozen.
      const rest = await makeRestaurant(opts.restaurant);
      const blast = await makeBroadcast(rest.id, {
        status: 'sent',
        channels: 'both',
        smsBody: 'Half price wings tonight.',
        ...opts.campaign
      });
      const run = await makeRun(blast.id, {
        status: 'done',
        finishedAt: new Date(),
        ...opts.run
      });
      const cust = await makeCustomer(rest.id, custOver);
      return { rest, cust, campaignId: blast.id, off: null, run };
    }
  }
}

/**
 * A restaurant in New York with its birthday automation, active and on email
 * unless told otherwise, offering a free dessert. `celebrant` adds a guest whose
 * birthday is `birthday` (30 July by default, the birthday specs' day).
 */
export async function makeBirthdayRestaurant(
  opts: {
    restaurant?: Insert<typeof restaurant>;
    campaign?: Insert<typeof campaign>;
    birthday?: { month: number; day: number };
  } = {}
) {
  const birthday = opts.birthday ?? { month: 7, day: 30 };
  const rest = await makeRestaurant({ timezone: 'America/New_York', ...opts.restaurant });
  const { campaign: camp, template } = await makeAutomation(
    rest.id,
    'birthday',
    { name: 'Birthday offer', channels: 'email', status: 'active', ...opts.campaign },
    [{ name: 'Birthday offer', description: 'A free dessert to celebrate your birthday' }]
  );
  const celebrant = (over: Insert<typeof customer> = {}) =>
    makeCustomer(rest.id, { birthdayMonth: birthday.month, birthdayDay: birthday.day, ...over });
  return { rest, campaign: camp, template, celebrant };
}
