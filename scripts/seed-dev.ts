import { neon } from '@neondatabase/serverless';
import { sql, and, eq, inArray, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from '../src/lib/server/db/schema.ts';

/**
 * **Dev only.** Builds a fake restaurant with ~190 days of history on whatever
 * `DATABASE_URL` points at, deleting the previous run first. The guards in
 * `assertScratchDatabase` and `wipe()` are what keep it off real data.
 *
 * Plain Node, not Vite: `$lib/server/db` reads `$env/dynamic/private`, so this
 * builds its own client and writes campaign and template rows directly. Values
 * are hashed from each day, never random, so reseeding gives identical charts.
 * Keep the file to erasable syntax: no enums, namespaces or parameter properties.
 */

const SLUG = 'bella-vista-kitchen';

/**
 * Marker row stamped on every restaurant this script creates. `wipe()` refuses
 * to delete a restaurant without one (the slug alone proves nothing), and
 * `SEED_FORCE` does not bypass that. A campaign row because the app filters
 * `type` to known values, so it is invisible.
 */
const MARKER_TYPE = 'seed-fixture';
const MARKER_NAME = 'Created by scripts/seed-dev.ts. Deleting this un-marks the fixture';

/**
 * The seeded owner's address: the first `LEAD_NOTIFY_EMAIL` entry, plus-tagged.
 * Sign-in is a one-time code by email, so a `.test` address cannot be signed in
 * as, and the bare address already holds a team admin account (`user.email` is
 * unique). Falls back to `.test` when nothing is configured.
 */
function ownerEmail(): string {
  const first = (process.env.LEAD_NOTIFY_EMAIL ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean)[0];
  if (!first) return 'owner@bellavista.test';

  const at = first.lastIndexOf('@');
  if (at < 1) return 'owner@bellavista.test';
  return `${first.slice(0, at)}+${SLUG}@${first.slice(at + 1)}`.toLowerCase();
}

const OWNER_EMAIL = ownerEmail();

// A provider owes `dashboardHistory` `HISTORY_DAYS + 1` = 181 days inclusive,
// or the 90-day tile silently loses its percentage. 190 leaves margin.
const DAYS = 190;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Point .env at the Neon dev branch first.');
  process.exit(1);
}

// Printed before anything is written: the one visible clue which database this is.
console.log(`seeding ${new URL(url).host}`);

const db = drizzle(neon(url), { schema });
const {
  campaign,
  campaignRun,
  customer,
  message,
  offer,
  offerItem,
  offerTemplate,
  partner,
  restaurant,
  restaurantMember,
  reviewCountEntry,
  user
} = schema;

/* ------------------------------------------------------------------ values */

/** FNV-1a over a day string and a salt. Same shape as demo.ts's `hashDay`. */
function hashDay(day: string, salt: string): number {
  let h = 2166136261;
  for (const ch of `${day}:${salt}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

const DAY_MS = 86_400_000;

function dayString(offsetFromToday: number): string {
  return new Date(Date.now() + offsetFromToday * DAY_MS).toISOString().slice(0, 10);
}

/** An instant inside a given local day, at the hour the hash picks. */
function instantOn(day: string, salt: string, fromHour = 11, toHour = 21): Date {
  const hour = fromHour + Math.floor(hashDay(day, `${salt}:hour`) * (toHour - fromHour));
  const minute = Math.floor(hashDay(day, `${salt}:min`) * 60);
  // America/New_York as a flat +4 in UTC: the hours are midday-to-evening, so
  // an hour of DST slop cannot push a row across the local midnight.
  const at = Date.parse(`${day}T00:00:00.000Z`) + (hour + 4) * 3_600_000 + minute * 60_000;
  // Never in the future.
  return new Date(Math.min(at, Date.now() - 60_000));
}

/** Signups for a day: a rising trend, busier on Friday and Saturday. */
function signupsOn(day: string, index: number): number {
  const progress = index / DAYS;
  const growth = 0.65 + 0.7 * progress;
  const weekday = new Date(`${day}T12:00:00.000Z`).getUTCDay();
  const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;
  return Math.round(hashDay(day, 'signups') * 4.2 * growth * busy);
}

const FIRST_NAMES = [
  'Sofia',
  'Marcus',
  'Priya',
  'Elena',
  'Jonah',
  'Amara',
  'Diego',
  'Naomi',
  'Tomas',
  'Isabel',
  'Hugo',
  'Leila',
  'Owen',
  'Ruth',
  'Kenji',
  'Mira',
  'Andre',
  'Clara',
  'Felix',
  'Nadia',
  'Ivan',
  'Rosa',
  'Samir',
  'Talia'
];
// A surname for most guests, a middle name for some, one word for a few: the
// shapes `firstName()` and the customer list have to cope with.
const LAST_NAMES = [
  'Rossi',
  'Okafor',
  'Nakamura',
  'Haddad',
  'Lindqvist',
  'Moreau',
  'Patel',
  'Castillo',
  'Novak',
  'Mensah',
  'Byrne',
  'Almeida',
  'Kowalski',
  'Ferreira',
  'Quinn',
  'Adeyemi'
];

/* -------------------------------------------------------------------- wipe */

/**
 * Refuses to run when the database holds restaurants that are neither the
 * fixture nor the demo. Waivable with `SEED_FORCE=1`; the marker check in
 * `wipe()` is not, and still protects every one of those restaurants.
 */
async function assertScratchDatabase(): Promise<void> {
  const others = await db
    .select({ slug: restaurant.slug, name: restaurant.name })
    .from(restaurant)
    .where(and(ne(restaurant.slug, SLUG), eq(restaurant.isDemo, false)));

  if (others.length === 0) return;
  if (process.env.SEED_FORCE === '1') {
    console.warn(
      `  warning: ${others.length} other restaurant(s) live here. Continuing because SEED_FORCE=1`
    );
    return;
  }

  const list = others.map((r) => `    - ${r.name} (${r.slug})`).join('\n');
  throw new Error(
    `this database holds ${others.length} restaurant(s) that are not the fixture:\n${list}\n` +
      `  That looks like a shared or production database, not a scratch one.\n` +
      `  Check DATABASE_URL. To seed anyway, re-run with SEED_FORCE=1. The fixture\n` +
      `  marker still protects every one of those restaurants from being deleted.`
  );
}

/**
 * Removes the previous run and nothing else: every delete is scoped to the
 * fixture, which must carry the marker row. Order follows the RESTRICT keys
 * from offers and messages to campaigns.
 */
async function wipe(): Promise<void> {
  if (SLUG === 'trattoria-sole') throw new Error('that is the demo restaurant');

  const [existing] = await db
    .select({ id: restaurant.id, name: restaurant.name })
    .from(restaurant)
    .where(eq(restaurant.slug, SLUG));

  let seededOwnerId: string | null = null;

  if (existing) {
    // The whole safety argument: without this the target is identified by slug alone.
    const [marker] = await db
      .select({ id: campaign.id, ownerId: campaign.body })
      .from(campaign)
      .where(and(eq(campaign.restaurantId, existing.id), eq(campaign.type, MARKER_TYPE)))
      .limit(1);

    seededOwnerId = marker?.ownerId ?? null;

    if (!marker) {
      throw new Error(
        `a restaurant already owns the slug "${SLUG}" and it is not this script's fixture:\n` +
          `    ${existing.name} (${existing.id})\n` +
          `  It carries no seed marker, so as far as this script can tell its guests,\n` +
          `  offers and campaigns are somebody's real data. Refusing to touch it.\n` +
          `\n` +
          `  Check DATABASE_URL first. There is deliberately no flag to override this:\n` +
          `  a flag would make the guard advisory, which is the same as not having one.\n` +
          `  If you are certain it is disposable, delete it by hand and run again.`
      );
    }
  }

  if (existing) {
    const campaigns = await db
      .select({ id: campaign.id })
      .from(campaign)
      .where(eq(campaign.restaurantId, existing.id));
    const ids = campaigns.map((c) => c.id);

    await db.delete(message).where(eq(message.restaurantId, existing.id));
    // `offer_item` cascades with its offer.
    await db.delete(offer).where(eq(offer.restaurantId, existing.id));
    if (ids.length) await db.delete(campaignRun).where(inArray(campaignRun.campaignId, ids));
    // An automation's offers cascade with their campaign; the sweep below takes the library ones.
    await db.delete(campaign).where(eq(campaign.restaurantId, existing.id));
    await db.delete(offerTemplate).where(eq(offerTemplate.restaurantId, existing.id));
    // customer, review_count_entry and restaurant_member all cascade.
    await db.delete(restaurant).where(eq(restaurant.id, existing.id));
    console.log('  removed the previous seed');
  }

  // Only the account the last run created, by recorded id. "Every owner member
  // of the fixture" also describes a real owner given a look at it, and deleting
  // them cascades to their sessions and every other membership they hold.
  if (seededOwnerId) {
    await db.delete(user).where(eq(user.id, seededOwnerId));
  }
}

/* -------------------------------------------------------------------- seed */

async function seed(): Promise<void> {
  await assertScratchDatabase();
  await wipe();

  // Minted first so the marker can record it. `user.id` has no default anyway.
  const ownerId = crypto.randomUUID();

  const [rest] = await db
    .insert(restaurant)
    .values({
      name: 'Bella Vista Kitchen',
      slug: SLUG,
      timezone: 'America/New_York',
      // A .test host, so a clicked link in dev fails loudly.
      orderingUrl: 'https://order.bellavista.test',
      // Both doors, so the in-store tiles and the offer page's chooser are exercised.
      redemption: 'both',
      // Set so `hasPlaceId` is true and the review tile offers to refresh.
      googlePlaceId: 'ChIJseed0000000000000000000',
      googleReviewUrl:
        'https://search.google.com/local/writereview?placeid=ChIJseed0000000000000000000',
      // The email previews' Reply-To and CAN-SPAM footer.
      contactEmail: 'hello@bellavista.test',
      address: '148 Mulberry Street, New York, NY 10013',
      isDemo: false,
      createdAt: new Date(Date.now() - DAYS * DAY_MS)
    })
    .returning({ id: restaurant.id });

  // Stamped before anything else, so a run that dies partway still leaves a
  // fixture the next run can clean up.
  await db.insert(campaign).values({
    restaurantId: rest.id,
    type: MARKER_TYPE,
    name: MARKER_NAME,
    // The one account this run creates; `body` means nothing on a row of this type.
    body: ownerId,
    status: 'draft'
  });
  console.log(`  restaurant ${rest.id} (marked as a seed fixture)`);

  /* --- campaigns ------------------------------------------------------- */

  // Automations first: their offers point at them, and a CHECK refuses
  // `template_id` on an automation row.
  const automationRows = await db
    .insert(campaign)
    .values([
      {
        restaurantId: rest.id,
        type: 'welcome',
        name: 'Welcome offer',
        // 'both' so the text previews render; stage columns match production's defaults.
        channels: 'both',
        reminderChannels: 'email',
        reviewChannels: 'both',
        status: 'active'
      },
      {
        restaurantId: rest.id,
        type: 'birthday',
        name: 'Birthday offer',
        channels: 'both',
        reminderChannels: 'email',
        status: 'active'
      },
      {
        // Migration 0037 leaves a real restaurant's programme switched off; the fixture's is
        // on, as its owner would have it, so development has invites and rewards to show.
        restaurantId: rest.id,
        type: 'referral',
        name: 'Refer a friend',
        channels: 'both',
        reminderChannels: 'email',
        status: 'active',
        rewardCap: 5
      }
    ])
    .returning({ id: campaign.id, type: campaign.type });

  const welcome = automationRows.find((c) => c.type === 'welcome')!;
  const birthday = automationRows.find((c) => c.type === 'birthday')!;
  const referral = automationRows.find((c) => c.type === 'referral')!;

  // Three gifts, so the offer page's choice and the per-offer figures have
  // something to show. The birthday sends one.
  const welcomeOffers = await db
    .insert(offerTemplate)
    .values([
      {
        restaurantId: rest.id,
        campaignId: welcome.id,
        position: 0,
        name: 'Welcome offer',
        description: 'A free tiramisù on your next visit',
        promoCode: 'WELCOME10'
      },
      {
        restaurantId: rest.id,
        campaignId: welcome.id,
        position: 1,
        name: 'Welcome offer 2',
        description: 'A complimentary limoncello with your first order',
        promoCode: 'LIMONCELLO'
      },
      {
        restaurantId: rest.id,
        campaignId: welcome.id,
        position: 2,
        name: 'Welcome offer 3',
        description: 'Garlic knots on the house',
        promoCode: 'KNOTS'
      }
    ])
    .returning({
      id: offerTemplate.id,
      description: offerTemplate.description,
      promoCode: offerTemplate.promoCode
    });

  const [birthdayOfferTemplate] = await db
    .insert(offerTemplate)
    .values({
      restaurantId: rest.id,
      campaignId: birthday.id,
      position: 0,
      name: 'Birthday offer',
      description: 'A free dessert to celebrate your birthday'
    })
    .returning({ id: offerTemplate.id });

  await db.insert(offerTemplate).values({
    restaurantId: rest.id,
    campaignId: referral.id,
    position: 0,
    name: 'Refer a friend',
    description: '$5 off $15'
  });

  // The library: offers a one-time campaign attaches, owned by no campaign.
  const libraryRows = await db
    .insert(offerTemplate)
    .values([
      {
        restaurantId: rest.id,
        name: 'Slow Tuesday',
        description: 'A complimentary glass of house wine with any main'
      },
      {
        restaurantId: rest.id,
        name: 'Bring a friend',
        description: 'Two starters for the price of one'
      }
    ])
    .returning({ id: offerTemplate.id, name: offerTemplate.name });

  const libraryId = (name: string) => libraryRows.find((t) => t.name === name)!.id;

  const broadcastRows = await db
    .insert(campaign)
    .values([
      {
        restaurantId: rest.id,
        type: 'broadcast',
        name: 'August slow week',
        templateId: libraryId('Slow Tuesday'),
        channels: 'email',
        subject: 'A glass on us this Tuesday',
        body: "It's been quiet this week, so we're pouring.\n\nCome by any Tuesday this month.",
        status: 'sent',
        sentAt: new Date(Date.now() - 12 * DAY_MS)
      },
      {
        restaurantId: rest.id,
        type: 'broadcast',
        name: 'Autumn menu',
        channels: 'email',
        subject: 'The autumn menu is here',
        body: 'Six new dishes, and the mushroom ragù is back.',
        status: 'draft'
      }
    ])
    .returning({ id: campaign.id });

  console.log(
    `  5 offers, ${automationRows.length + broadcastRows.length} campaigns (welcome sends ${welcomeOffers.length})`
  );

  /* --- guests, offers and the ledger ----------------------------------- */

  const customers: Array<Record<string, unknown>> = [];
  const offers: Array<Record<string, unknown>> = [];
  // One row per gift on each offer.
  const items: Array<Record<string, unknown>> = [];
  const picks: Array<{ offerId: string; itemId: string }> = [];
  const messages: Array<Record<string, unknown>> = [];
  let seq = 0;

  // Two partner codes, up since 75 days ago; a share of later guests is credited to each.
  const partnerSince = dayString(-75);
  const partnerRows = await db
    .insert(partner)
    .values([
      {
        restaurantId: rest.id,
        name: 'Main Street Barber',
        key: 'main-street-barber',
        createdAt: instantOn(partnerSince, 'partner:barber', 9, 10)
      },
      {
        restaurantId: rest.id,
        name: 'Iron Works Gym',
        key: 'iron-works-gym',
        createdAt: instantOn(partnerSince, 'partner:gym', 9, 10)
      }
    ])
    .returning({ id: partner.id });

  for (let i = 0; i <= DAYS; i++) {
    const day = dayString(-(DAYS - i));
    for (let n = 0; n < signupsOn(day, i); n++) {
      seq += 1;
      const salt = `${n}:${seq}`;
      const joined = instantOn(day, `join:${salt}`, 11, 21);
      const first = FIRST_NAMES[seq % FIRST_NAMES.length];
      const last = LAST_NAMES[(seq * 7) % LAST_NAMES.length];
      const nameShape = hashDay(day, `name:${salt}`);
      const name =
        nameShape < 0.08
          ? first
          : nameShape < 0.2
            ? `${first} ${FIRST_NAMES[(seq + 5) % FIRST_NAMES.length]} ${last}`
            : `${first} ${last}`;
      const customerId = crypto.randomUUID();

      // ~60% agree to texts, ~35% give a birthday. Both month and day or
      // neither — `customer_birthday_valid` rejects half a date.
      const wantsSms = hashDay(day, `sms:${salt}`) < 0.6;
      const hasBirthday = hashDay(day, `bday:${salt}`) < 0.35;
      const month = 1 + Math.floor(hashDay(day, `bmonth:${salt}`) * 12);
      const dayOfMonth = 1 + Math.floor(hashDay(day, `bday-of:${salt}`) * 28);

      // Once the codes went up: ~12% via the barber card, ~8% via the gym card.
      const source = hashDay(day, `source:${salt}`);
      const partnerId =
        day >= partnerSince
          ? source < 0.12
            ? partnerRows[0].id
            : source < 0.2
              ? partnerRows[1].id
              : null
          : null;

      customers.push({
        id: customerId,
        restaurantId: rest.id,
        partnerId,
        name,
        email: `${first.toLowerCase()}.${seq}@example.test`,
        phone: `+1212555${String(1000 + (seq % 9000)).padStart(4, '0')}`,
        birthdayMonth: hasBirthday ? month : null,
        birthdayDay: hasBirthday ? dayOfMonth : null,
        emailConsentAt: joined,
        smsConsentAt: wantsSms ? joined : null,
        unsubscribeToken: `seed-${customerId}`,
        createdAt: joined,
        updatedAt: joined
      });

      // The welcome offer, issued at signup; ~55% click a few days later.
      const offerId = crypto.randomUUID();
      const afterDays = 1 + Math.floor(hashDay(day, `lag:${salt}`) * 12);
      const clickDay = -(DAYS - i) + afterDays;
      // A click still owing is dropped, not clamped to now, or the last
      // fortnight of the chart would carry a spike.
      const clickedAt =
        hashDay(day, `click:${salt}`) < 0.55 && clickDay <= 0
          ? instantOn(dayString(clickDay), `use:${salt}`)
          : null;
      // ~15% redeem in store, a few after clicking as well. Same lag rule.
      const redeemDay = -(DAYS - i) + 1 + Math.floor(hashDay(day, `rlag:${salt}`) * 14);
      const redeemedAt =
        hashDay(day, `redeem:${salt}`) < 0.15 && redeemDay <= 0
          ? instantOn(dayString(redeemDay), `show:${salt}`, 17, 21)
          : null;

      offers.push({
        id: offerId,
        token: `seed-${offerId}`,
        restaurantId: rest.id,
        customerId,
        campaignId: welcome.id,
        runId: null,
        issuedAt: joined,
        // The pick is written once the items exist (`applyPicks`).
        clickedAt,
        redeemedAt
      });

      // Every guest is offered all the gifts; an engaged guest picked one,
      // weighted 55/30/15. An unengaged guest has not picked, as in production.
      const roll = hashDay(day, `pick:${salt}`);
      const pickIndex = Math.min(roll < 0.55 ? 0 : roll < 0.85 ? 1 : 2, welcomeOffers.length - 1);
      welcomeOffers.forEach((template, index) => {
        const itemId = crypto.randomUUID();
        items.push({
          id: itemId,
          offerId,
          templateId: template.id,
          position: index,
          description: template.description,
          promoCode: template.promoCode
        });
        if ((clickedAt || redeemedAt) && index === pickIndex) picks.push({ offerId, itemId });
      });

      messages.push({
        restaurantId: rest.id,
        customerId,
        offerId,
        campaignId: welcome.id,
        channel: 'email',
        kind: 'initial',
        recipient: `${first.toLowerCase()}.${seq}@example.test`,
        status: 'sent',
        sentAt: joined,
        createdAt: joined
      });
      if (wantsSms) {
        messages.push({
          restaurantId: rest.id,
          customerId,
          offerId,
          campaignId: welcome.id,
          channel: 'sms',
          kind: 'initial',
          recipient: `+1212555${String(1000 + (seq % 9000)).padStart(4, '0')}`,
          status: 'sent',
          sentAt: joined,
          createdAt: joined
        });
      }
    }
  }

  await insertChunked(customer, customers);
  await insertChunked(offer, offers);
  // After the offers: `offer_item.offer_id` is a foreign key.
  await insertChunked(offerItem, items);
  await applyPicks(picks);
  console.log(
    `  ${customers.length} guests, ${offers.length} welcome offers, ${items.length} gifts`
  );

  /* --- birthday offers -------------------------------------------------- */

  // A slice of guests who gave a birthday. Each appears once and each run holds
  // one guest, so `offer_customer_active_uq` cannot collide.
  const birthdayGuests = customers.filter((c) => c.birthdayMonth !== null).slice(0, 120);

  // One run per issue day, keyed by that date: the shape the birthday job
  // actually leaves behind, and what its once-a-year check reads.
  const dayOf = (index: number) =>
    dayString(-(DAYS - Math.floor((index / birthdayGuests.length) * DAYS)));

  const runDays = [...new Set(birthdayGuests.map((_, index) => dayOf(index)))];
  const runRows = runDays.length
    ? await db
        .insert(campaignRun)
        .values(
          runDays.map((day) => ({
            campaignId: birthday.id,
            status: 'done',
            plannedRecipients: 0,
            runKey: day,
            startedAt: instantOn(day, `brun:${day}`, 8, 9),
            finishedAt: instantOn(day, `bdone:${day}`, 9, 10)
          }))
        )
        .returning({ id: campaignRun.id, runKey: campaignRun.runKey })
    : [];
  const runFor = new Map(runRows.map((r) => [r.runKey, r.id]));

  const birthdayOffers: Array<Record<string, unknown>> = [];
  const birthdayItems: Array<Record<string, unknown>> = [];
  const birthdayPicks: Array<{ offerId: string; itemId: string }> = [];
  birthdayGuests.forEach((guest, index) => {
    const day = dayOf(index);
    const runId = runFor.get(day)!;
    const issued = instantOn(day, `bissue:${index}`, 8, 10);
    // ~62% use their birthday link the same evening.
    const clickedAt =
      hashDay(day, `bclick:${index}`) < 0.62 ? instantOn(day, `buse:${index}`, 18, 21) : null;
    const id = crypto.randomUUID();

    birthdayOffers.push({
      id,
      token: `seed-b-${id}`,
      restaurantId: rest.id,
      customerId: guest.id,
      campaignId: birthday.id,
      runId,
      issuedAt: issued,
      clickedAt
    });

    // One present, one gift — picked by the click that used it.
    const itemId = crypto.randomUUID();
    birthdayItems.push({
      id: itemId,
      offerId: id,
      templateId: birthdayOfferTemplate.id,
      position: 0,
      description: 'A free dessert to celebrate your birthday'
    });
    if (clickedAt) birthdayPicks.push({ offerId: id, itemId });

    messages.push({
      restaurantId: rest.id,
      customerId: guest.id,
      offerId: id,
      campaignId: birthday.id,
      runId,
      channel: 'email',
      kind: 'initial',
      recipient: guest.email,
      status: 'sent',
      sentAt: issued,
      createdAt: issued
    });
  });

  await insertChunked(offer, birthdayOffers);
  await insertChunked(offerItem, birthdayItems);
  await applyPicks(birthdayPicks);
  await insertChunked(message, messages);
  console.log(`  ${birthdayOffers.length} birthday offers, ${messages.length} ledger rows`);

  /* --- review readings -------------------------------------------------- */

  // Weekly, climbing 87 to 130. The first reading is older than the 182 days
  // `dashboardHistory` fetches, so `reviewBaseline` is non-null.
  const readings: Array<Record<string, unknown>> = [];
  for (let back = DAYS + 14; back >= 0; back -= 7) {
    const progress = 1 - back / (DAYS + 14);
    readings.push({
      restaurantId: rest.id,
      count: Math.round(87 + progress * 43),
      rating: Math.round((4.3 + progress * 0.4) * 10) / 10,
      source: 'places',
      createdAt: new Date(Date.now() - back * DAY_MS)
    });
  }
  await insertChunked(reviewCountEntry, readings);
  console.log(`  ${readings.length} review readings`);

  /* --- the owner -------------------------------------------------------- */

  // A user row and a membership, and no credential account: owners sign in by
  // one-time code and have no password. An address already taken is somebody
  // else's account (the previous run's was deleted by id above), so refuse
  // rather than delete by address.
  const [clash] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.email, OWNER_EMAIL))
    .limit(1);
  if (clash) {
    throw new Error(
      `an account already uses ${OWNER_EMAIL}, and this script did not create it:\n` +
        `    ${clash.id} (role: ${clash.role})\n` +
        `  It is somebody's login, so it is not going to be deleted to make room.\n` +
        `  Point SEED_OWNER at a different address by reordering LEAD_NOTIFY_EMAIL,\n` +
        `  or remove that account by hand if you are certain it is disposable.`
    );
  }

  const userId = ownerId;
  const now = new Date();
  await db.insert(user).values({
    id: userId,
    name: 'Bella Vista Owner',
    email: OWNER_EMAIL,
    emailVerified: true,
    role: 'owner',
    createdAt: now,
    updatedAt: now
  });
  await db.insert(restaurantMember).values({ userId, restaurantId: rest.id });

  console.log('');
  console.log('done. sign in at /login as a restaurant owner with:');
  console.log(`  ${OWNER_EMAIL}`);
  console.log('  (a one-time code is emailed; owners have no password)');
  console.log(`  dashboard: /dashboard/${SLUG}`);
  if (OWNER_EMAIL.endsWith('.test')) {
    console.log('');
    console.log('  note: that address cannot receive mail, so the code will not arrive.');
    console.log('  Set LEAD_NOTIFY_EMAIL to an inbox you read and seed again.');
  }
}

/** Inserts in batches: Postgres caps a statement at 65535 bound parameters. */
async function insertChunked(
  table: Parameters<typeof db.insert>[0],
  rows: Array<Record<string, unknown>>,
  size = 400
): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    await db.insert(table).values(rows.slice(i, i + size) as never);
  }
}

/** Records each engaged offer's pick. After the items, since an offer names one of its own. */
async function applyPicks(
  picks: Array<{ offerId: string; itemId: string }>,
  size = 400
): Promise<void> {
  for (let i = 0; i < picks.length; i += size) {
    const rows = picks.slice(i, i + size).map((p) => sql`(${p.offerId}, ${p.itemId})`);
    await db.execute(sql`
      update ${offer} set "chosen_item_id" = v.item_id
      from (values ${sql.join(rows, sql`, `)}) as v (offer_id, item_id)
      where ${offer.id} = v.offer_id
    `);
  }
}

// A refusal is expected, not a crash: print the message alone, no stack trace.
try {
  await seed();
} catch (e) {
  console.error('');
  console.error(e instanceof Error ? e.message : e);
  console.error('');
  // `exitCode`, not `process.exit()`: exiting with open handles trips a libuv
  // assertion on Windows that prints below the message.
  process.exitCode = 1;
}
