import { sql } from 'drizzle-orm';
import type { Redemption } from '../../redemption.ts';
import { DAY_MS, HOUR_MS } from '../../wall-clock.ts';
import type { Db } from './index.ts';
import {
  campaign,
  campaignRun,
  customer,
  demoLead,
  message,
  offer,
  offerItem,
  offerTemplate,
  partner,
  referralReward,
  restaurant,
  restaurantMember,
  reviewCountEntry,
  user,
  type Channel,
  type MessageKind,
  type MessageStatus,
} from './schema.ts';

/**
 * Development data, so every screen has something true to show after a fresh `npm run dev`:
 * an admin, an owner of two restaurants, and four months of history at the first one (signups
 * by partner and by friend, every follow-up stage, referral rewards, birthdays, a sent, a
 * scheduled and a draft campaign, a few failed sends, review readings), and two demo leads.
 * Values are hashed from the day and offset from now, so every seed draws the same charts. Runs
 * only on an empty database (no users) and returns whether it wrote.
 *
 * Built from rows, not the app's functions: plain Node runs this (`npm run db:seed`), and the
 * app's modules reach the database through SvelteKit's request store. Every row still obeys
 * the locks and rules the code enforces (one offer per send, a ledger row per claim, a pick on
 * every used offer, one birthday run per local day).
 */
export async function seed(db: Db): Promise<boolean> {
  if ((await db.select({ id: user.id }).from(user).limit(1)).length) return false;
  const ownerId = await people(db);
  await hearthAndBarley(db, ownerId);
  await juniperNoodleBar(db, ownerId);
  await demoLeads(db);
  return true;
}

async function people(db: Db): Promise<string> {
  const ownerId = crypto.randomUUID();
  await db.insert(user).values([
    {
      id: crypto.randomUUID(),
      name: 'Avery Admin',
      email: 'admin@example.com',
      emailVerified: true,
      role: 'admin',
    },
    { id: ownerId, name: 'Olive Owner', email: 'owner@example.com', emailVerified: true },
  ]);
  return ownerId;
}

/** The main restaurant: busy, both doors, New York, everything switched on. */
async function hearthAndBarley(db: Db, ownerId: string): Promise<void> {
  const place = await openRestaurant(db, ownerId, {
    restaurant: {
      name: 'Hearth & Barley',
      slug: 'hearth-and-barley',
      timezone: 'America/New_York',
      orderingUrl: 'https://order.example.com/hearth-and-barley',
      orderingPhone: '+12125550142',
      redemption: 'both',
      googleReviewUrl: 'https://search.google.com/local/writereview?placeid=example',
      contactEmail: 'hello@example.com',
      address: '40 Linden Street, Your Town, ST 00000',
      createdAt: daysAgo(DAYS),
    },
    utcOffset: 5,
    welcomeGifts: [
      ['Dessert', 'A free slice of honey cake', 'WELCOME'],
      ['Drink', 'A house lemonade with your first order', 'LEMONADE'],
      ['Starter', 'Rosemary flatbread on the house', 'FLATBREAD'],
    ],
    referralActive: true,
  });
  const partners = await db
    .insert(partner)
    .values(
      [
        { restaurantId: place.id, name: 'Linden Street Barber', key: 'linden-barber' },
        { restaurantId: place.id, name: 'Riverside Climbing Gym', key: 'riverside-gym' },
      ].map((p) => ({ ...p, createdAt: daysAgo(70) })),
    )
    .returning({ id: partner.id });

  const h = new History(place);
  const guests = signups(h, {
    days: DAYS,
    rate: 4.2,
    phonePrefix: '+1212555',
    partners,
    referrals: true,
  });
  followUps(h, guests, { reviews: true, invitesSince: daysAgo(90) });
  referralRewards(h, guests);
  birthdays(h, guests);
  await broadcasts(db, h, guests);
  failedSends(h);
  await h.write(db);
  await reviewReadings(db, place.id);
}

/** A second, smaller restaurant for the same owner, so the switcher shows: in store, Pacific. */
async function juniperNoodleBar(db: Db, ownerId: string): Promise<void> {
  const place = await openRestaurant(db, ownerId, {
    restaurant: {
      name: 'Juniper Noodle Bar',
      slug: 'juniper-noodle-bar',
      timezone: 'America/Los_Angeles',
      redemption: 'in-store',
      contactEmail: 'noodles@example.com',
      address: '9 Harbor Road, Your Town, ST 00000',
      createdAt: daysAgo(50),
    },
    utcOffset: 8,
    welcomeGifts: [['Bun', 'A pork bun with any bowl', 'BUN']],
    referralActive: false,
  });
  const h = new History(place);
  const guests = signups(h, {
    days: 45,
    rate: 1.4,
    phonePrefix: '+1415555',
    partners: [],
    referrals: false,
  });
  followUps(h, guests, { reviews: false, invitesSince: null });
  birthdays(h, guests);
  await h.write(db);
}

async function demoLeads(db: Db): Promise<void> {
  // Two owners who tried the demo, one whose alert never went out, for the leads page.
  await db.insert(demoLead).values([
    {
      name: 'Rosa Delgado',
      email: 'rosa@example.com',
      phone: '+16175550142',
      createdAt: daysAgo(3),
      notifiedAt: daysAgo(3),
    },
    { name: 'Sam Okafor', email: 'sam@example.com', createdAt: daysAgo(12) },
  ]);
}

interface Gift {
  id: string;
  position: number;
  description: string;
  promoCode: string | null;
}

interface Place {
  id: string;
  redemption: Redemption;
  /** Hours behind UTC, close enough for "between 11 and 21 local". */
  utcOffset: number;
  welcome: { id: string; gifts: Gift[] };
  birthday: { id: string; gift: Gift };
  referral: { id: string; gift: Gift };
  library: Gift;
}

/** The restaurant, its owner, the three automations with their gifts and one library gift. */
async function openRestaurant(
  db: Db,
  ownerId: string,
  opts: {
    restaurant: typeof restaurant.$inferInsert;
    utcOffset: number;
    welcomeGifts: [name: string, description: string, code: string][];
    referralActive: boolean;
  },
): Promise<Place> {
  const [{ id }] = await db
    .insert(restaurant)
    .values(opts.restaurant)
    .returning({ id: restaurant.id });
  await db.insert(restaurantMember).values({ userId: ownerId, restaurantId: id });
  const [welcome, birthday, referral] = await db
    .insert(campaign)
    .values(
      [
        { type: 'welcome' as const, name: 'Welcome offer', status: 'active' as const },
        { type: 'birthday' as const, name: 'Birthday offer', status: 'active' as const },
        {
          type: 'referral' as const,
          name: 'Refer a friend',
          status: opts.referralActive ? ('active' as const) : ('draft' as const),
          rewardCap: 5,
        },
      ].map((c) => ({
        ...c,
        restaurantId: id,
        channels: 'both' as const,
        createdAt: daysAgo(DAYS),
      })),
    )
    .returning({ id: campaign.id });
  const gift = (
    campaignId: string | null,
    position: number,
    name: string,
    description: string,
    promoCode: string | null,
  ) => ({
    restaurantId: id,
    campaignId,
    position,
    name,
    description,
    promoCode,
  });
  const templates = await db
    .insert(offerTemplate)
    .values([
      ...opts.welcomeGifts.map(([name, description, code], i) =>
        gift(welcome.id, i, name, description, code),
      ),
      gift(birthday.id, 0, 'Birthday', 'A free dessert for your birthday', 'BDAY'),
      gift(referral.id, 0, 'Referral reward', '$5 off $15', 'FRIEND5'),
      gift(null, 0, 'Quiet Tuesday', 'A glass of house wine with any main', 'TUESDAY'),
    ])
    .returning();
  const welcomeGifts = templates.slice(0, opts.welcomeGifts.length);
  const [bday, ref, lib] = templates.slice(opts.welcomeGifts.length);
  return {
    id,
    redemption: opts.restaurant.redemption ?? 'online',
    utcOffset: opts.utcOffset,
    welcome: { id: welcome.id, gifts: welcomeGifts },
    birthday: { id: birthday.id, gift: bday },
    referral: { id: referral.id, gift: ref },
    library: lib,
  };
}

/** A signed-up guest as the stories below read them. */
interface Guest {
  row: typeof customer.$inferInsert & { id: string; createdAt: Date };
  welcomeOfferId: string;
  /** When the welcome gift first counted as used by the restaurant's doors; null if unused. */
  usedAt: Date | null;
  texts: boolean;
}

/**
 * Collects one restaurant's history as rows, then writes them in a few batched statements in
 * foreign-key order. Seeding row by row made the first `npm run dev` noticeably slower.
 */
class History {
  guests: (typeof customer.$inferInsert)[] = [];
  runs: (typeof campaignRun.$inferInsert)[] = [];
  rewards: (typeof referralReward.$inferInsert)[] = [];
  offers: (typeof offer.$inferInsert)[] = [];
  items: (typeof offerItem.$inferInsert)[] = [];
  messages: (typeof message.$inferInsert)[] = [];

  readonly place: Place;

  // Not a parameter property: plain Node only strips types.
  constructor(place: Place) {
    this.place = place;
  }

  /** An offer of `gifts`; a door stamp also records the pick, as every door does. */
  issue(
    customerId: string,
    campaignId: string,
    gifts: Gift[],
    issuedAt: Date,
    stamps: { clickedAt?: Date | null; redeemedAt?: Date | null; pick?: number } = {},
    send: { runId?: string; rewardId?: string } = {},
  ): string {
    const id = crypto.randomUUID();
    const itemIds = gifts.map((gift) => {
      const itemId = crypto.randomUUID();
      this.items.push({
        id: itemId,
        offerId: id,
        templateId: gift.id,
        position: gift.position,
        description: gift.description,
        promoCode: gift.promoCode,
      });
      return itemId;
    });
    const used = stamps.clickedAt || stamps.redeemedAt;
    this.offers.push({
      id,
      token: crypto.randomUUID().replaceAll('-', ''),
      restaurantId: this.place.id,
      customerId,
      campaignId,
      runId: send.runId ?? null,
      rewardId: send.rewardId ?? null,
      issuedAt,
      clickedAt: stamps.clickedAt ?? null,
      redeemedAt: stamps.redeemedAt ?? null,
      chosenItemId: used ? itemIds[Math.min(stamps.pick ?? 0, itemIds.length - 1)] : null,
    });
    return id;
  }

  /** One ledger row, sent unless told otherwise. */
  send(
    guest: Guest['row'],
    campaignId: string,
    kind: MessageKind,
    channel: Channel,
    at: Date,
    ref: { offerId?: string | null; runId?: string; status?: MessageStatus; error?: string } = {},
  ): void {
    const status = ref.status ?? 'sent';
    this.messages.push({
      restaurantId: this.place.id,
      customerId: guest.id,
      offerId: ref.offerId ?? null,
      campaignId,
      runId: ref.runId ?? null,
      channel,
      kind,
      recipient: channel === 'email' ? guest.email : guest.phone,
      status,
      error: ref.error ?? null,
      sentAt: status === 'sent' ? at : null,
      createdAt: at,
    });
  }

  /** Both channels the guest can be reached on, under one campaign's `both`. */
  sendBoth(
    guest: Guest,
    campaignId: string,
    kind: MessageKind,
    at: Date,
    offerId: string,
    runId?: string,
  ) {
    this.send(guest.row, campaignId, kind, 'email', at, { offerId, runId });
    if (guest.texts) this.send(guest.row, campaignId, kind, 'sms', at, { offerId, runId });
  }

  async write(db: Db): Promise<void> {
    for (const rows of chunks(this.guests)) await db.insert(customer).values(rows);
    for (const rows of chunks(this.runs)) await db.insert(campaignRun).values(rows);
    for (const rows of chunks(this.rewards)) await db.insert(referralReward).values(rows);
    // An offer names its picked item and the item its offer, so picks go on afterwards.
    for (const rows of chunks(this.offers)) {
      await db.insert(offer).values(rows.map((o) => ({ ...o, chosenItemId: null })));
    }
    for (const rows of chunks(this.items)) await db.insert(offerItem).values(rows);
    for (const rows of chunks(this.offers.filter((o) => o.chosenItemId))) {
      const picks = rows.map((o) => sql`(${o.id}, ${o.chosenItemId})`);
      await db.execute(
        sql`update offer set chosen_item_id = pick.item
          from (values ${sql.join(picks, sql`, `)}) as pick(id, item)
          where offer.id = pick.id`,
      );
    }
    for (const rows of chunks(this.messages)) await db.insert(message).values(rows);
  }
}

/**
 * Guests joining day by day with their welcome offer and its welcome email and text. Some come
 * through a partner's code, some through a friend's link (a friend beats a partner).
 */
function signups(
  h: History,
  opts: {
    days: number;
    rate: number;
    phonePrefix: string;
    partners: { id: string }[];
    referrals: boolean;
  },
): Guest[] {
  const { place } = h;
  const guests: Guest[] = [];
  let n = 0;
  for (let ago = opts.days; ago >= 0; ago--) {
    const day = dayString(ago);
    for (let i = 0; i < signupsOn(day, opts.days - ago, opts.days, opts.rate); i++) {
      n += 1;
      const salt = `${i}:${n}`;
      const joined = instantOn(day, `join:${salt}`, place.utcOffset);
      const first = FIRST[n % FIRST.length];
      const texts = hash(day, `sms:${salt}`) < 0.6;
      const birthdayMonth = hash(day, `bday:${salt}`) < 0.35 ? 1 + (n % 12) : null;
      const source = hash(day, `source:${salt}`);
      // A friend who already used their own gift, chosen by the hash.
      const referrers = guests.filter((g) => g.usedAt && g.usedAt < joined && !g.row.partnerId);
      const referredBy =
        opts.referrals && ago <= 60 && source > 0.88 && referrers.length
          ? referrers[Math.floor(hash(day, `ref:${salt}`) * referrers.length)].row.id
          : null;
      const partnerId =
        !referredBy && opts.partners.length && ago <= 70 && source < 0.2
          ? opts.partners[source < 0.12 ? 0 : 1].id
          : null;
      const row = {
        id: crypto.randomUUID(),
        restaurantId: place.id,
        name: `${first} ${LAST[(n * 7) % LAST.length]}`,
        email: `${first.toLowerCase()}.${n}@example.com`,
        phone: `${opts.phonePrefix}${String(1000 + n).padStart(4, '0')}`,
        birthdayMonth,
        birthdayDay: birthdayMonth ? 1 + (n % 28) : null,
        emailConsentAt: joined,
        smsConsentAt: texts ? joined : null,
        unsubscribeToken: crypto.randomUUID(),
        partnerId,
        referredByCustomerId: referredBy,
        createdAt: joined,
      };
      h.guests.push(row);

      // About half use the gift within a fortnight, through the doors this restaurant has.
      const useAgo = ago - 1 - Math.floor(hash(day, `lag:${salt}`) * 12);
      const useDay = useAgo >= 0 ? dayString(useAgo) : null;
      const online = place.redemption !== 'in-store';
      const inStore = place.redemption !== 'online';
      const clickedAt =
        useDay && online && hash(day, `click:${salt}`) < 0.55
          ? instantOn(useDay, `use:${salt}`, place.utcOffset)
          : null;
      const redeemedAt =
        useDay && inStore && hash(day, `redeem:${salt}`) < (online ? 0.15 : 0.45)
          ? instantOn(useDay, `show:${salt}`, place.utcOffset, 17, 21)
          : null;
      const pick = hash(day, `pick:${salt}`) < 0.6 ? 0 : hash(day, `pick2:${salt}`) < 0.7 ? 1 : 2;
      const offerId = h.issue(row.id, place.welcome.id, place.welcome.gifts, joined, {
        clickedAt,
        redeemedAt,
        pick,
      });
      const guest = {
        row,
        welcomeOfferId: offerId,
        usedAt: earliest(clickedAt, redeemedAt),
        texts,
      };
      guests.push(guest);
      h.sendBoth(guest, place.welcome.id, 'welcome', joined, offerId);
    }
  }
  return guests;
}

/**
 * The hourly job's history: a reminder 4 days after an unused welcome (email, the reminder's
 * default), a review request a day after first use, a referral invite an hour after it for a
 * guest with no partner. A stage whose time has not come yet is left owed, as the job would.
 */
function followUps(
  h: History,
  guests: Guest[],
  opts: { reviews: boolean; invitesSince: Date | null },
): void {
  const { place } = h;
  const now = Date.now();
  for (const guest of guests) {
    const remindAt = new Date(guest.row.createdAt.getTime() + 4 * DAY_MS + 2 * HOUR_MS);
    if (remindAt.getTime() < now && (!guest.usedAt || guest.usedAt > remindAt)) {
      h.send(guest.row, place.welcome.id, 'reminder', 'email', remindAt, {
        offerId: guest.welcomeOfferId,
      });
    }
    if (!guest.usedAt) continue;
    const reviewAt = new Date(guest.usedAt.getTime() + DAY_MS + 3 * HOUR_MS);
    if (opts.reviews && reviewAt.getTime() < now) {
      h.sendBoth(guest, place.welcome.id, 'review-request', reviewAt, guest.welcomeOfferId);
    }
    const inviteAt = new Date(guest.usedAt.getTime() + HOUR_MS);
    const localHour = (inviteAt.getUTCHours() - place.utcOffset + 24) % 24;
    if (
      opts.invitesSince &&
      !guest.row.partnerId &&
      guest.usedAt >= opts.invitesSince &&
      localHour >= 9 &&
      localHour < 21 &&
      inviteAt.getTime() < now
    ) {
      h.sendBoth(guest, place.referral.id, 'referral-invite', inviteAt, guest.welcomeOfferId);
    }
  }
}

/**
 * A reward for each friend whose welcome gift counted as used, at most five per referrer, paid
 * two hours later with its own offer and message. The last day's are left for the hourly job.
 */
function referralRewards(h: History, guests: Guest[]): void {
  const { place } = h;
  const byId = new Map(guests.map((g) => [g.row.id, g]));
  const paid = new Map<string, number>();
  for (const friend of guests) {
    const referrer = friend.row.referredByCustomerId && byId.get(friend.row.referredByCustomerId);
    if (!referrer || !friend.usedAt) continue;
    const at = new Date(friend.usedAt.getTime() + 2 * HOUR_MS);
    if (at.getTime() > Date.now() - DAY_MS || (paid.get(referrer.row.id) ?? 0) >= 5) continue;
    paid.set(referrer.row.id, (paid.get(referrer.row.id) ?? 0) + 1);
    const rewardId = crypto.randomUUID();
    h.rewards.push({
      id: rewardId,
      restaurantId: place.id,
      campaignId: place.referral.id,
      referrerId: referrer.row.id,
      friendId: friend.row.id,
      createdAt: at,
    });
    const offerId = h.issue(
      referrer.row.id,
      place.referral.id,
      [place.referral.gift],
      at,
      {},
      {
        rewardId,
      },
    );
    h.sendBoth(referrer, place.referral.id, 'referral-reward', at, offerId);
  }
}

/**
 * One done run per restaurant-local day that had birthdays since the guest joined, at 09:00,
 * each guest once, with a few gifts used since.
 */
function birthdays(h: History, guests: Guest[]): void {
  const { place } = h;
  const days = new Map<string, Guest[]>();
  for (const guest of guests) {
    const { birthdayMonth: month, birthdayDay: dayOfMonth } = guest.row;
    if (!month || !dayOfMonth) continue;
    const day = lastOccurrence(month, dayOfMonth);
    // Only a birthday after the day they joined: that day's run had already gone out.
    if (day > guest.row.createdAt.toISOString().slice(0, 10)) {
      days.set(day, [...(days.get(day) ?? []), guest]);
    }
  }
  for (const [day, born] of days) {
    const startedAt = instantOn(day, 'birthday', place.utcOffset, 9, 10);
    const runId = crypto.randomUUID();
    h.runs.push({
      id: runId,
      campaignId: place.birthday.id,
      status: 'done',
      plannedRecipients: born.length,
      localDate: day,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + 60_000),
    });
    for (const guest of born) {
      const used = hash(day, guest.row.email) < 0.3;
      const offerId = h.issue(
        guest.row.id,
        place.birthday.id,
        [place.birthday.gift],
        startedAt,
        used
          ? place.redemption === 'online'
            ? { clickedAt: past(startedAt.getTime() + 6 * HOUR_MS) }
            : { redeemedAt: past(startedAt.getTime() + 10 * HOUR_MS) }
          : {},
        { runId },
      );
      h.sendBoth(guest, place.birthday.id, 'birthday', startedAt, offerId, runId);
    }
  }
}

/**
 * Three campaigns: one sent 18 days ago with its finished run (a gift for everyone on the list
 * then, some used), one scheduled for next week and a draft.
 */
async function broadcasts(db: Db, h: History, guests: Guest[]): Promise<void> {
  const { place } = h;
  const startedAt = instantOn(dayString(18), 'broadcast', place.utcOffset, 17, 18);
  const finishedAt = new Date(startedAt.getTime() + 6 * 60_000);
  const [sent] = await db
    .insert(campaign)
    .values([
      {
        restaurantId: place.id,
        type: 'broadcast',
        name: 'Quiet Tuesdays',
        templateId: place.library.id,
        channels: 'both',
        subject: 'Quiet Tuesdays are back',
        body: 'Tuesday evenings are calm again, so we are pouring a glass of house wine with any main.',
        smsBody: 'Quiet Tuesdays are back: house wine with a main.',
        status: 'sent',
        sentAt: finishedAt,
        createdAt: daysAgo(20),
      },
      {
        restaurantId: place.id,
        type: 'broadcast',
        name: 'New Year’s Eve tasting',
        channels: 'email',
        subject: 'Our New Year’s Eve tasting menu',
        body: 'Five courses, one sitting at 8pm. Reply to this email to hold a table.',
        status: 'scheduled',
        scheduledFor: instantOn(dayString(-5), 'scheduled', place.utcOffset, 17, 18),
        createdAt: daysAgo(2),
      },
      {
        restaurantId: place.id,
        type: 'broadcast',
        name: 'Spring menu',
        subject: 'The spring menu is here',
        body: 'Six new dishes, and the pea risotto is back.',
        status: 'draft',
        createdAt: daysAgo(1),
      },
    ])
    .returning({ id: campaign.id });

  const audience = guests.filter((g) => g.row.createdAt < startedAt);
  const runId = crypto.randomUUID();
  h.runs.push({
    id: runId,
    campaignId: sent.id,
    status: 'done',
    plannedRecipients: audience.length,
    startedAt,
    finishedAt,
  });
  for (const [index, guest] of audience.entries()) {
    const clickedAt =
      hash('broadcast', guest.row.email) < 0.2
        ? past(startedAt.getTime() + (1 + (index % 48)) * HOUR_MS)
        : null;
    const offerId = h.issue(
      guest.row.id,
      sent.id,
      [place.library],
      startedAt,
      { clickedAt },
      {
        runId,
      },
    );
    h.sendBoth(guest, sent.id, 'broadcast', startedAt, offerId, runId);
  }
}

/**
 * Turns a handful of recent sends into failures with the errors the providers and the ledger
 * really write, so the failed-sends page and the console's badge have something to show. Each
 * is one "Send again" would still send: unused gifts for reminders, used ones for reviews.
 */
function failedSends(h: History): void {
  const unused = new Set(h.offers.filter((o) => !o.chosenItemId).map((o) => o.id));
  const recent = (kind: MessageKind, channel: Channel, unusedOnly = false) =>
    h.messages
      .filter(
        (m) =>
          m.kind === kind &&
          m.channel === channel &&
          m.status === 'sent' &&
          (!unusedOnly || unused.has(m.offerId!)),
      )
      .slice(-3);
  const fail = (m: (typeof h.messages)[number] | undefined, error: string, accepted = false) => {
    if (!m) return;
    m.status = 'failed';
    m.error = error;
    // A bounce comes back after the provider accepted it; anything else never left.
    if (!accepted) m.sentAt = null;
  };
  const [r1, r2, r3] = recent('reminder', 'email', true);
  fail(r1, 'bounced: Permanent/General', true);
  fail(r2, 'suppressed: bounce');
  fail(r3, 'Request timed out');
  const [s1, s2] = recent('review-request', 'sms');
  fail(s1, `21211: The 'To' number ${s1?.recipient} is not a valid phone number.`);
  fail(s2, "21614: 'To' number is not a valid mobile number");
  const [b1, b2] = recent('broadcast', 'email');
  fail(b1, 'bounced: Transient/MailboxFull', true);
  fail(b2, 'No answer from the provider was recorded. Check before sending again.');
}

/** Weekly Google review readings, climbing from 87 to 130. */
async function reviewReadings(db: Db, restaurantId: string): Promise<void> {
  const readings = [];
  for (let ago = DAYS + 14; ago >= 0; ago -= 7) {
    const progress = 1 - ago / (DAYS + 14);
    readings.push({
      restaurantId,
      count: Math.round(87 + progress * 43),
      rating: Math.round((4.3 + progress * 0.4) * 10) / 10,
      createdAt: daysAgo(ago),
    });
  }
  await db.insert(reviewCountEntry).values(readings);
}

const DAYS = 120;

const FIRST = [
  'Sofia',
  'Marcus',
  'Priya',
  'Elena',
  'Jonah',
  'Amara',
  'Theo',
  'Nadia',
  'Felix',
  'Iris',
  'Mateo',
  'Hana',
  'Owen',
  'Leila',
  'Ravi',
  'Clara',
  'Diego',
  'Maya',
  'Sam',
  'Zoe',
];
const LAST = [
  'Alvarez',
  'Bennett',
  'Chen',
  'Dubois',
  'Edwards',
  'Fischer',
  'Garcia',
  'Hughes',
  'Ito',
  'Jensen',
  'Kowalski',
  'Lopez',
  'Moreau',
  'Nakamura',
  'Okafor',
  'Patel',
];

/** FNV-1a over a day and a salt, scaled to [0, 1): the seed's only randomness. */
function hash(day: string, salt: string): number {
  let h = 2166136261;
  for (const ch of `${day}:${salt}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const dayString = (ago: number) => daysAgo(ago).toISOString().slice(0, 10);
const past = (ms: number) => new Date(Math.min(ms, Date.now() - 60_000));
const earliest = (a: Date | null, b: Date | null) => (a && b ? (a < b ? a : b) : (a ?? b));

/**
 * An instant inside `day` between the given local hours. Today's is clamped to before now; a
 * later day is a schedule and stays ahead.
 */
function instantOn(day: string, salt: string, utcOffset: number, fromHour = 11, toHour = 21): Date {
  const hour = fromHour + Math.floor(hash(day, `${salt}:h`) * (toHour - fromHour));
  const minute = Math.floor(hash(day, `${salt}:m`) * 60);
  const at = Date.parse(`${day}T00:00:00Z`) + (hour + utcOffset) * HOUR_MS + minute * 60_000;
  // Decided by the day: early in a UTC day, today's local evening is over 24 hours ahead.
  return Date.parse(day) > Date.now() ? new Date(at) : past(at);
}

/** The most recent past date (`YYYY-MM-DD`, before today) with this month and day. */
function lastOccurrence(month: number, dayOfMonth: number): string {
  const today = dayString(0);
  const year = Number(today.slice(0, 4));
  const monthDay = `${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
  return `${monthDay < today.slice(5) ? year : year - 1}-${monthDay}`;
}

/** Signups for a day: a rising trend, busier at the weekend. */
function signupsOn(day: string, index: number, days: number, rate: number): number {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;
  return Math.round(hash(day, 'signups') * rate * (0.65 + (0.7 * index) / days) * busy);
}

// Postgres caps one statement at 65535 parameters.
function* chunks<T>(rows: T[], size = 400): Generator<T[]> {
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}
