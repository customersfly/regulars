import { neon } from '@neondatabase/serverless';
import { sql, and, eq, inArray, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from '../src/lib/server/db/schema.ts';

/**
 * **Dev only.** A fake restaurant on the dev database, with enough history
 * that every tile, every chart and all three ranges have something in them.
 * `npm run db:seed` has no place in any deploy workflow and must never be
 * pointed at production — it deletes and rebuilds a restaurant wholesale.
 * Nothing routes it to dev by itself: it connects to whatever `.env` says
 * `DATABASE_URL` is, which is why the guards in `assertScratchDatabase` and
 * `wipe()` exist rather than trusting the environment file.
 *
 * ## Why this does not import the app
 *
 * `$lib/server/db` reads `$env/dynamic/private`, a SvelteKit virtual module
 * that resolves only inside Vite, so a plain Node script cannot use it — nor
 * `ensureWelcomeCampaign`, nor the test harness's row builders, all of which
 * reach it. It therefore builds its own client and writes the campaign and
 * template rows directly. The cost of that is real: this file has to be kept
 * honest against the schema by hand.
 *
 * ## Why the numbers are hashed rather than random
 *
 * `demoHistory` in `src/lib/server/demo.ts` makes the same choice for the same
 * reason: a chart that reshuffles every time you reseed cannot be compared with
 * the one you were looking at a minute ago, and "did my change break the chart
 * or is it just different today?" is not a question worth having. Every value
 * below comes from an FNV-1a hash of the day it belongs to, so two runs a week
 * apart produce byte-identical charts.
 *
 * Run with `npm run db:seed`. Node strips the types natively, so keep this file
 * to erasable syntax — no enums, no namespaces, no parameter properties.
 */

const SLUG = 'bella-vista-kitchen';

/**
 * Proof that a restaurant is this script's own fixture and not somebody's
 * business.
 *
 * The slug alone is not proof of anything. It is an ordinary restaurant name,
 * `DATABASE_URL` points wherever `.env` says, and `wipe()` deletes a
 * restaurant's messages, offers, campaigns, templates and the row itself —
 * so identifying the target by slug means one wrong environment file destroys
 * real data. Printing the hostname first tells you which database it was
 * *after* you have read the line; it stops nothing.
 *
 * So the seed stamps every restaurant it creates with a marker row, and
 * refuses to delete a restaurant that does not carry one. A real restaurant
 * that happens to own this slug has no marker, and the script stops instead of
 * erasing it. **This check has no override** — `SEED_FORCE` does not bypass it.
 *
 * A campaign row rather than a column, because it needs no migration and is
 * invisible to the app: every query on `campaign` filters `type` to
 * `'broadcast'` or one of `AUTOMATION_TYPES`, so nothing lists it, sends it,
 * or counts it.
 */
const MARKER_TYPE = 'seed-fixture';
const MARKER_NAME = 'Created by scripts/seed-dev.ts — deleting this un-marks the fixture';

/**
 * The seeded owner's address, taken from `LEAD_NOTIFY_EMAIL`.
 *
 * A fixture wants a `.test` address, and owner sign-in is a one-time code by
 * email, so a `.test` one cannot be signed in as — nothing is delivered to a
 * reserved TLD. `LEAD_NOTIFY_EMAIL` is already an inbox somebody reads, and
 * already configured, so it is the address to borrow rather than a new variable
 * to invent. It is comma-separated (see `platformNotifyRecipients`); the first
 * entry is the one used, because a `user` has one address.
 *
 * **Plus-tagged, and that is load-bearing rather than tidy.** The addresses in
 * `LEAD_NOTIFY_EMAIL` belong to the CustomersFly team, who already have *admin*
 * accounts under exactly those addresses. `user.email` is unique, so seeding an
 * owner on a bare one would either collide or — through the wipe below, which
 * deletes the previous owner by address — delete a real administrator's login
 * every time somebody reseeded. The tag routes to the same inbox while being a
 * different account, which is what makes the fixture an owner rather than a
 * hazard. The wipe is separately restricted to `role = 'owner'`, so the two
 * mistakes would have to be made together.
 *
 * Falls back to a `.test` address when nothing is configured, which is honest:
 * the seed still works, and the login simply is not reachable by mail. There is
 * no password fallback — owners do not have passwords (see the owner block in
 * `seed()`), so an unreachable address means an unreachable login, and the
 * script says so rather than inventing a way around it.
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

/**
 * `dashboardHistory` fetches `HISTORY_DAYS + 2` = 182 days, and a provider owes
 * `HISTORY_DAYS + 1` = 181 inclusive — one short and the 90-day tile silently
 * loses its percentage, which is how it shipped once (decisions.md §16). 190
 * leaves margin at both ends.
 */
const DAYS = 190;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Point .env at the Neon dev branch first.');
  process.exit(1);
}

// Said out loud before anything is written. This script points at whatever
// DATABASE_URL says, and the one protection against that being the wrong
// database is that you can see which one it is.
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
  // The restaurant is America/New_York, so a local hour is that hour plus four
  // or five. Built in UTC with a flat four added rather than through Intl:
  // this only has to land the row on the right *local* day, and the hours
  // above are all midday-to-evening, so an hour of DST slop cannot push one
  // across midnight either way.
  const at = Date.parse(`${day}T00:00:00.000Z`) + (hour + 4) * 3_600_000 + minute * 60_000;
  // Never in the future: a signup dated tomorrow is a row no query will find
  // where it expects to, and a click dated tomorrow has not happened.
  return new Date(Math.min(at, Date.now() - 60_000));
}

/**
 * Signups for a day: a rising trend, busier on Friday and Saturday.
 *
 * The same three modifiers `demoHistory` uses, because they are what makes a
 * chart look like a restaurant rather than like noise — a flat series tells you
 * nothing about whether the chart is drawing the data correctly.
 */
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
// Signup collects a full name, so the fixture carries one: a surname for most
// guests, a second given name for some, and one word for the few who typed
// only that — the shapes `firstName()` and the customer list have to cope with.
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
 * Refuses to run against a database that holds somebody's real restaurants.
 *
 * The fixture's own row and the demo do not count; anything else does. This is
 * the "are you sure this is a scratch database?" gate, and unlike the marker
 * check below it can be waived with `SEED_FORCE=1` — a shared dev branch that
 * happens to carry a provisioned restaurant is a real situation, and the
 * marker still protects that restaurant either way.
 */
async function assertScratchDatabase(): Promise<void> {
  const others = await db
    .select({ slug: restaurant.slug, name: restaurant.name })
    .from(restaurant)
    .where(and(ne(restaurant.slug, SLUG), eq(restaurant.isDemo, false)));

  if (others.length === 0) return;
  if (process.env.SEED_FORCE === '1') {
    console.warn(
      `  warning: ${others.length} other restaurant(s) live here — continuing because SEED_FORCE=1`
    );
    return;
  }

  const list = others.map((r) => `    - ${r.name} (${r.slug})`).join('\n');
  throw new Error(
    `this database holds ${others.length} restaurant(s) that are not the fixture:\n${list}\n` +
      `  That looks like a shared or production database, not a scratch one.\n` +
      `  Check DATABASE_URL. To seed anyway, re-run with SEED_FORCE=1 — the fixture\n` +
      `  marker still protects every one of those restaurants from being deleted.`
  );
}

/**
 * Removes the previous run, and nothing else.
 *
 * Two things stand between this and somebody's data. Every delete is scoped to
 * one restaurant id or one owner's email — and that restaurant has to prove it
 * belongs to this script by carrying the marker row (see `MARKER_TYPE`), or
 * nothing is deleted at all.
 *
 * Order follows the foreign keys: offers and messages hold RESTRICT references
 * to campaigns, so they go first, and the restaurant's own cascade cannot be
 * relied on to reach them.
 */
async function wipe(): Promise<void> {
  if (SLUG === 'trattoria-sole') throw new Error('that is the demo restaurant');

  const [existing] = await db
    .select({ id: restaurant.id, name: restaurant.name })
    .from(restaurant)
    .where(eq(restaurant.slug, SLUG));

  let seededOwnerId: string | null = null;

  if (existing) {
    // The whole safety argument. Without this the script identifies its target
    // by slug alone, and a real restaurant that owns that slug is deleted.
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
          `  Check DATABASE_URL first. There is deliberately no flag to override this —\n` +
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
    // `offer_item` cascades with its offer, which is what frees the RESTRICT
    // from a gift to the offer it was issued from.
    await db.delete(offer).where(eq(offer.restaurantId, existing.id));
    if (ids.length) await db.delete(campaignRun).where(inArray(campaignRun.campaignId, ids));
    // The automations' own offers cascade with their campaign
    // (`offer_template.campaign_id`); the sweep below takes the library ones.
    await db.delete(campaign).where(eq(campaign.restaurantId, existing.id));
    await db.delete(offerTemplate).where(eq(offerTemplate.restaurantId, existing.id));
    // customer, review_count_entry and restaurant_member all cascade.
    await db.delete(restaurant).where(eq(restaurant.id, existing.id));
    console.log('  removed the previous seed');
  }

  // Exactly the account the last run created, by the id it recorded — never a
  // user inferred from membership.
  //
  // Inference was the bug: "every `role = 'owner'` member of this restaurant"
  // reads as a description of the fixture's own login, and is in fact a
  // description of anyone who was given a look at it. Owners can belong to
  // several restaurants, so granting a real one access to inspect the fixture
  // meant the next reseed deleted their account — and with it, by cascade,
  // their sessions, their credential and every other membership they held. The
  // `role` filter I added first only ever protected admins, which is the one
  // group unlikely to be granted a membership in the first place.
  //
  // A recorded id cannot describe anyone else. If the marker has none — a
  // fixture from before this was tracked — nothing is deleted, and the
  // collision check below explains what to do rather than guessing.
  if (seededOwnerId) {
    await db.delete(user).where(eq(user.id, seededOwnerId));
  }
}

/* -------------------------------------------------------------------- seed */

async function seed(): Promise<void> {
  await assertScratchDatabase();
  await wipe();

  // Minted before anything is written, so the marker can record it in the same
  // breath as the restaurant. `user.id` has no default in the generated auth
  // schema, so supplying it is the normal path here anyway.
  const ownerId = crypto.randomUUID();

  const [rest] = await db
    .insert(restaurant)
    .values({
      name: 'Bella Vista Kitchen',
      slug: SLUG,
      timezone: 'America/New_York',
      // Every seeded offer's /go link lands here — a .test host, so a clicked
      // link in dev fails loudly rather than reaching somebody's real site.
      orderingUrl: 'https://order.bellavista.test',
      // Both doors, so the dashboard draws its in-store tiles and /go/{token}
      // opens the chooser for any seeded offer.
      redemption: 'both',
      // Set so `hasPlaceId` is true and the review tile offers to refresh.
      googlePlaceId: 'ChIJseed0000000000000000000',
      googleReviewUrl:
        'https://search.google.com/local/writereview?placeid=ChIJseed0000000000000000000',
      // Both feed the email previews: contactEmail becomes the Reply-To, and
      // address the CAN-SPAM footer. Without them the previews fall back to
      // CustomersFly's own, which is correct for the demo and wrong here.
      contactEmail: 'hello@bellavista.test',
      address: '148 Mulberry Street, New York, NY 10013',
      isDemo: false,
      createdAt: new Date(Date.now() - DAYS * DAY_MS)
    })
    .returning({ id: restaurant.id });

  // Immediately, before anything else is written. A run that dies partway
  // through must still leave a restaurant the next run recognises as its own —
  // stamping this at the end instead would turn any mid-seed crash into a
  // fixture that can never be cleaned up by the script that made it.
  await db.insert(campaign).values({
    restaurantId: rest.id,
    type: MARKER_TYPE,
    name: MARKER_NAME,
    // The id of the one account this run creates, so the next run can delete
    // that account and no other. `body` is a broadcast's message text and means
    // nothing on a row of this type, which is why it is free to carry this.
    body: ownerId,
    status: 'draft'
  });
  console.log(`  restaurant ${rest.id} (marked as a seed fixture)`);

  /* --- campaigns ------------------------------------------------------- */

  // The automations first, because their offers point *at* them
  // (`offer_template.campaign_id`) — and a CHECK refuses an automation row
  // that fills in `template_id`, which is a broadcast's column alone.
  const automationRows = await db
    .insert(campaign)
    .values([
      {
        restaurantId: rest.id,
        type: 'welcome',
        name: 'Welcome offer',
        // 'both' so the text previews render out of the box — the whole point
        // of seeding this is to look at them. The stage columns are written
        // explicitly to match production's defaults: review texts on, the
        // unprompted reminder off.
        channels: 'both',
        reminderChannels: 'email',
        reviewChannels: 'both',
        status: 'active'
      },
      {
        restaurantId: rest.id,
        type: 'birthday',
        name: 'Birthday offer',
        // 'both' for the same reason, and because it is what a provisioned
        // restaurant now gets (decisions.md §45).
        channels: 'both',
        reminderChannels: 'email',
        status: 'active'
      }
    ])
    .returning({ id: campaign.id, type: campaign.type });

  const welcome = automationRows.find((c) => c.type === 'welcome')!;
  const birthday = automationRows.find((c) => c.type === 'birthday')!;

  // The welcome offers **three** gifts to pick from, which is the shape worth
  // having in a fixture: one offer exercises nothing the per-offer figures or
  // the choice on the offer page are for (decisions.md §52). The birthday
  // sends one.
  const welcomeOffers = await db
    .insert(offerTemplate)
    .values([
      {
        restaurantId: rest.id,
        campaignId: welcome.id,
        position: 0,
        name: 'Welcome offer',
        description: 'A free tiramisù on your next visit',
        // The message previews then show the promo-code shape too.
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
  // One row per gift on each offer — a welcome offer carries one per active
  // welcome offer, and the stamps live here as well as rolled up on the offer.
  const items: Array<Record<string, unknown>> = [];
  const picks: Array<{ offerId: string; itemId: string }> = [];
  const messages: Array<Record<string, unknown>> = [];
  let seq = 0;

  // Two partner codes, up since 75 days ago (decisions.md §53). A share of the
  // guests who joined after that day scanned one, so Signups by source has rows
  // whose take-up genuinely differs from the tables.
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

      // Once the codes went up, about 12% scanned the barber card and 8% the
      // gym card; everyone else joined at the tables.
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

      // The welcome offer, issued at signup. ~55% of guests use their tracked
      // ordering link a few days later, which is what fills the clicks chart.
      const offerId = crypto.randomUUID();
      const afterDays = 1 + Math.floor(hashDay(day, `lag:${salt}`) * 12);
      const clickDay = -(DAYS - i) + afterDays;
      // A guest who joined three days ago with a twelve-day lag simply has not
      // clicked yet. Dropping the click rather than clamping it to now is what
      // keeps the last fortnight of the chart shaped like the rest of it
      // instead of carrying a spike of everything still owing.
      const clickedAt =
        hashDay(day, `click:${salt}`) < 0.55 && clickDay <= 0
          ? instantOn(dayString(clickDay), `use:${salt}`)
          : null;
      // The fixture has both doors: a further ~15% walk in and show the gift
      // to staff instead, a few of them after clicking as well, which is what
      // fills the redemptions chart and gives the use rate a reason to differ
      // from the click rate. Same lag rule as the click, for the same reason.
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
        // Engagement is the offer's. The pick that goes with it is written once
        // the items exist (`picks`, below), as a door tap writes it in production.
        clickedAt,
        redeemedAt
      });

      // The gifts: every guest is offered all of them. A guest who used their
      // link picked one, weighted 55/30/15 so each offer's take-up genuinely
      // differs from its neighbour's; a guest who has not used it has not
      // picked, exactly as in production (decisions.md §52).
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

  // Issued to a slice of guests who gave a birthday, spread across the window.
  //
  // `offer_customer_active_uq` is a full unique index on `(customer_id,
  // coalesce(run_id, campaign_id))`. Each guest appears once and each run
  // holds one guest, so nothing here can collide.
  const birthdayGuests = customers.filter((c) => c.birthdayMonth !== null).slice(0, 120);

  // One run per day that issued anything, keyed by that day.
  //
  // The birthday job names each run by its own local date, and the once-a-year
  // check reads runs from the same year, so a single run holding six months of
  // sends is a history the job could never have produced. Anyone debugging
  // `birthdays.ts` against this fixture would be reasoning about an impossible
  // shape. A run per issue day is what the job actually leaves behind.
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

  // Weekly, climbing 87 → 130. The first is deliberately *older* than the 182
  // days `dashboardHistory` fetches: that reading is the baseline, and without
  // one the review chart opens at zero and appears to have gained its whole
  // history overnight.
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

  // A user row and a membership, and deliberately **no credential account**.
  //
  // An owner signs in with a one-time code by email and has no password at all.
  // That is a product rule, not an accident: `auth.ts` enables
  // `emailAndPassword` for one reason — "passwords exist only for the shared
  // per-restaurant staff credential" — and `issueStaffCredential` will not
  // widen the `owner` role for exactly this, calling out the risk of putting
  // "a password on an account that deliberately has none".
  //
  // The first version of this script did precisely that. It bought a way to
  // sign in without waiting for mail, and the price was three things: a
  // fixture whose login exercised a path no real owner can use, a
  // publicly-known password on any database this ran against, and a script
  // quietly contradicting an invariant two other modules are written to hold.
  //
  // If a password-backed login is wanted for testing, the dashboard's "Create
  // the staff login" button issues one through `issueStaffCredential` — the
  // real path, one click, and the seed does not have to hand-roll auth rows.
  //
  // Anything already holding this address is somebody else's account — the
  // previous run's was deleted by id above. Refusing is the only safe move:
  // deleting by address is what would let a reseed take out a real login, and
  // the unique constraint would otherwise fail here with a Postgres error that
  // says nothing about what to do.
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
  console.log('  (a one-time code is emailed — owners have no password)');
  console.log(`  dashboard: /dashboard/${SLUG}`);
  if (OWNER_EMAIL.endsWith('.test')) {
    console.log('');
    console.log('  note: that address cannot receive mail, so the code will not arrive.');
    console.log('  Set LEAD_NOTIFY_EMAIL to an inbox you read and seed again.');
  }
}

/**
 * Inserts in batches.
 *
 * neon-http sends one HTTP request per statement and Postgres caps a statement
 * at 65535 bound parameters, so a few thousand rows of a dozen columns each
 * exceeds it in one go.
 */
async function insertChunked(
  table: Parameters<typeof db.insert>[0],
  rows: Array<Record<string, unknown>>,
  size = 400
): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    await db.insert(table).values(rows.slice(i, i + size) as never);
  }
}

/**
 * Records each engaged offer's pick. After the items, because an offer points
 * at one of its own items and cannot name one that does not exist yet — the
 * order production writes them in too, where the pick is a later door tap.
 */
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

// A refusal is an expected outcome here, not a crash. Left to the top-level
// await, the rejection prints a stack trace over the message that matters and
// then, on Windows, a libuv assertion on the way out — so the one line telling
// you the database is not what you thought scrolls past unread.
try {
  await seed();
} catch (e) {
  console.error('');
  console.error(e instanceof Error ? e.message : e);
  console.error('');
  // `exitCode` rather than `process.exit()`: forcing the process down while
  // the HTTP agent still holds handles trips a libuv assertion on Windows,
  // which prints below the message and reads like the script itself broke.
  process.exitCode = 1;
}
