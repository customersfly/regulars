import type { Cookies } from '@sveltejs/kit';
import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { brand } from '#lib/brand.js';
import { DEMO_OFFER_COOKIE, DEMO_RETENTION_DAYS, DEMO_SLUG } from '#lib/demo.js';
import { ACTIVITY_LIMIT, type ActivityItem, type DashboardStats } from '#lib/dashboard/stats.js';
import { toE164 } from '#lib/phone.js';
import { sendsSms } from '#lib/sms.js';
import { EMAIL_RE } from '#lib/validation.js';
import { DAY_MS } from '#lib/wall-clock.js';
import { createAutomations } from '#lib/server/automations.js';
import { clientKey } from '#lib/server/client-address.js';
import { generateToken } from '#lib/server/codes.js';
import { notifyRecipients } from '#lib/server/contact.js';
import { dashboardStats } from '#lib/server/dashboard.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  demoLead,
  message,
  offer,
  offerItem,
  offerTemplate,
  restaurant,
  type Campaign,
  type Channel,
  type MessageStatus,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { SAMPLE_ACTIVITY, withSample } from '#lib/server/demo-baseline.js';
import { sendEmail } from '#lib/server/email/send.js';
import { errorCode } from '#lib/server/error-code.js';
import { detailRows, operationalEmail } from '#lib/server/email/templates/layout.js';
import { previewMessage, SAMPLE_GUEST, type Preview } from '#lib/server/messages.js';
import { campaignGifts, giftsOf } from '#lib/server/offers.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { formatAge } from '#lib/server/time.js';

/**
 * The public walkthrough's server side. The demo restaurant is a real row with real
 * automations, so a visitor's signup, messages and doors run the product's own code; what the
 * demo does differently lives in `signupPolicy`, the eligibility rules (welcome only), delivery's
 * text cap (`SMS_DAILY_CAP.demo`) and here. Its guests are kept a week; leads are kept.
 */

const DEMO_RESTAURANT = {
  name: 'Trattoria Sole',
  slug: DEMO_SLUG,
  timezone: 'America/New_York',
  // Relative, so the online door lands on this deployment's stand-in whatever its origin.
  orderingUrl: '/demo/ordering',
  // Both doors, so a visitor can try the in-store redemption too. No phone: a made-up number
  // dials somebody.
  redemption: 'both',
  // A visitor who replies to the welcome reaches the people who run this site.
  contactEmail: brand.contactEmail,
  isDemo: true,
} satisfies typeof restaurant.$inferInsert;

// Two, so the walkthrough shows a choice.
const WELCOME_GIFTS = [
  { description: 'A free tiramisù on your next visit', promoCode: 'TIRAMISU' },
  { description: 'A glass of prosecco with your first order', promoCode: 'PROSECCO' },
];
const BIRTHDAY_GIFT = 'A complimentary dessert to celebrate your birthday';

// The review request's preview needs a link; the demo has no Google listing to point at, and
// a search for the name could land on a real restaurant.
const SAMPLE_REVIEW_PATH = '/demo';

/** The demo restaurant, or undefined before anyone opened the demo. */
async function demoRow(): Promise<Restaurant | undefined> {
  const [row] = await db().select().from(restaurant).where(eq(restaurant.slug, DEMO_SLUG)).limit(1);
  if (row && !row.isDemo) throw new Error(`demo: "${DEMO_SLUG}" belongs to a real restaurant`);
  return row;
}

/**
 * The demo restaurant, created with its gifts and automations the first time anything asks, so
 * a fresh deployment needs no seed step. The row and everything under it are one transaction
 * behind the slug's unique index: a second caller's insert waits for the first to commit, finds
 * the slug taken and reads the finished restaurant.
 */
export async function ensureDemoRestaurant(): Promise<Restaurant> {
  const found = await demoRow();
  if (found) return found;
  await db().transaction(async (tx) => {
    const [row] = await tx
      .insert(restaurant)
      .values(DEMO_RESTAURANT)
      .onConflictDoNothing()
      .returning({ id: restaurant.id });
    if (!row) return;
    await createAutomations(tx, row.id, WELCOME_GIFTS[0]);
    const automations = await tx
      .select({ id: campaign.id, type: campaign.type })
      .from(campaign)
      .where(eq(campaign.restaurantId, row.id));
    const idOf = (type: Campaign['type']) => automations.find((c) => c.type === type)!.id;
    await tx.insert(offerTemplate).values({
      restaurantId: row.id,
      campaignId: idOf('welcome'),
      position: 1,
      name: 'Prosecco',
      ...WELCOME_GIFTS[1],
    });
    await tx
      .update(offerTemplate)
      .set({ description: BIRTHDAY_GIFT })
      .where(eq(offerTemplate.campaignId, idOf('birthday')));
  });
  const made = await demoRow();
  if (!made) throw new Error('demo: the demo restaurant could not be created');
  return made;
}

/** The visitor behind a demo cookie: their guest row and welcome offer, never anyone else's. */
export type DemoVisitor = NonNullable<Awaited<ReturnType<typeof demoVisitor>>>;

/**
 * The cookie's offer, scoped to the demo restaurant: the cookie is the visitor's to edit, and a
 * real guest's token must resolve to nothing here.
 */
export async function demoVisitor(restaurantId: string, token: string | undefined) {
  if (!token) return null;
  const [row] = await db()
    .select({
      offerId: offer.id,
      token: offer.token,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      unsubscribeToken: customer.unsubscribeToken,
      joinedAt: customer.createdAt,
      clickedAt: offer.clickedAt,
      calledAt: offer.calledAt,
      redeemedAt: offer.redeemedAt,
      /** The gift picked, once a door was used. */
      gift: offerItem.description,
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
    .where(and(eq(offer.token, token), eq(offer.restaurantId, restaurantId)))
    .limit(1);
  return row ?? null;
}

/** Purges first and drops a cookie that names nobody. */
export async function demoVisit(
  cookies: Cookies,
  now = new Date(),
): Promise<{ restaurant: Restaurant; visitor: DemoVisitor | null }> {
  const r = await ensureDemoRestaurant();
  await tryPurgeDemo(now);
  const token = cookies.get(DEMO_OFFER_COOKIE);
  const visitor = await demoVisitor(r.id, token);
  if (token && !visitor) cookies.delete(DEMO_OFFER_COOKIE, { path: '/' });
  return { restaurant: r, visitor };
}

/**
 * Deletes demo guests who joined more than `DEMO_RETENTION_DAYS` before `now`, with their
 * offers, gifts and messages (by cascade). Real restaurants and leads are never touched.
 */
export async function purgeDemo(now: Date): Promise<{ guests: number }> {
  const cutoff = new Date(now.getTime() - DEMO_RETENTION_DAYS * DAY_MS);
  const demos = db()
    .select({ id: restaurant.id })
    .from(restaurant)
    .where(eq(restaurant.isDemo, true));
  const gone = await db()
    .delete(customer)
    .where(and(inArray(customer.restaurantId, demos), lt(customer.createdAt, cutoff)))
    .returning({ id: customer.id });
  return { guests: gone.length };
}

/** The purge for a visit or a signup, because the hourly job may be off. A failure stops neither. */
export async function tryPurgeDemo(now = new Date()): Promise<void> {
  try {
    await purgeDemo(now);
  } catch (e) {
    console.error(`demo: purge failed: ${errorCode(e)}`);
  }
}

/**
 * Forgets the visitor: their demo guest goes, so the same address can join again as new (the
 * demo matches by email, and only a new guest is handed a gift on screen).
 */
export async function startOver(restaurantId: string, token: string | undefined): Promise<void> {
  if (!token) return;
  const own = db()
    .select({ id: offer.customerId })
    .from(offer)
    .where(and(eq(offer.token, token), eq(offer.restaurantId, restaurantId)));
  await db()
    .delete(customer)
    .where(and(eq(customer.restaurantId, restaurantId), inArray(customer.id, own)));
}

export type SendState = 'sent' | 'failed' | 'unsent';

/** One later message, previewed, and when it would go. */
export interface LaterMessage {
  kind: 'reminder' | 'review-request' | 'birthday';
  preview: Preview;
}

/** Without a visitor, the messages are samples for the sample guest, with a real-length token. */
export async function demoMessages(r: Restaurant, visitor: DemoVisitor | null, origin: string) {
  const automations = await db()
    .select()
    .from(campaign)
    .where(and(eq(campaign.restaurantId, r.id), inArray(campaign.type, ['welcome', 'birthday'])));
  const welcome = automations.find((c) => c.type === 'welcome')!;
  const birthday = automations.find((c) => c.type === 'birthday');
  const [gifts, birthdayGifts, legs] = await Promise.all([
    // Every gift, not `giftsOf`: that narrows to the pick, and the welcome sent offered them all.
    visitor
      ? db()
          .select({
            id: offerItem.id,
            description: offerItem.description,
            promoCode: offerItem.promoCode,
          })
          .from(offerItem)
          .where(eq(offerItem.offerId, visitor.offerId))
          .orderBy(asc(offerItem.position), asc(offerItem.id))
      : campaignGifts(welcome.id),
    birthday ? campaignGifts(birthday.id) : [],
    visitor
      ? db()
          .select({ channel: message.channel, status: message.status })
          .from(message)
          .where(and(eq(message.offerId, visitor.offerId), eq(message.kind, 'welcome')))
          .orderBy(desc(message.createdAt))
      : [],
  ]);
  const token = visitor?.token ?? generateToken();
  const to = visitor ?? SAMPLE_GUEST;
  const sendState = (channel: Channel): SendState => {
    const status: MessageStatus | undefined = legs.find((l) => l.channel === channel)?.status;
    return status === 'sent' ? 'sent' : status === 'failed' ? 'failed' : 'unsent';
  };

  const later: LaterMessage[] = [
    {
      kind: 'reminder',
      preview: previewMessage({ kind: 'reminder', token, gifts }, r, origin, {
        to,
        texts: sendsSms(welcome.reminderChannels),
      }),
    },
    {
      kind: 'review-request',
      preview: previewMessage(
        { kind: 'review-request', token },
        { ...r, googleReviewUrl: r.googleReviewUrl ?? origin + SAMPLE_REVIEW_PATH },
        origin,
        { to, texts: sendsSms(welcome.reviewChannels) },
      ),
    },
  ];
  if (birthday && birthdayGifts[0]) {
    later.push({
      kind: 'birthday',
      preview: previewMessage({ kind: 'birthday', token, gift: birthdayGifts[0] }, r, origin, {
        to,
        texts: sendsSms(birthday.channels),
      }),
    });
  }

  return {
    welcome: previewMessage({ kind: 'welcome', token, gifts }, r, origin, {
      to,
      texts: sendsSms(welcome.channels),
    }),
    delivery: visitor
      ? {
          email: sendState('email'),
          sms: sendState('sms'),
          to: visitor.email,
          phone: visitor.phone,
        }
      : null,
    later,
  };
}

/** The gift the stand-in ordering page applies: the visitor's pick, else the first on offer. */
export async function orderingGift(r: Restaurant, visitor: DemoVisitor | null) {
  if (visitor) {
    const [gift] = await giftsOf(visitor.offerId);
    if (gift) return { description: gift.description, promoCode: gift.promoCode, own: true };
  }
  const [welcome] = await db()
    .select({ id: campaign.id })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, r.id), eq(campaign.type, 'welcome')));
  const [first] = welcome ? await campaignGifts(welcome.id) : [];
  return { description: first?.description ?? '', promoCode: first?.promoCode ?? null, own: false };
}

/** The demo's Results. Other visitors count in the figures but never appear by name. */
export async function demoResults(
  r: Restaurant,
  visitor: DemoVisitor | null,
  now = new Date(),
): Promise<{ stats: DashboardStats; activity: ActivityItem[] }> {
  const stats = withSample(await dashboardStats(r));
  return {
    stats,
    activity: [...visitorActivity(visitor, now), ...SAMPLE_ACTIVITY].slice(0, ACTIVITY_LIMIT),
  };
}

function visitorActivity(visitor: DemoVisitor | null, now: Date): ActivityItem[] {
  if (!visitor) return [];
  const detail = visitor.gift ? `${visitor.gift} · You` : 'You';
  const events: (Omit<ActivityItem, 'age'> & { at: Date | null })[] = [
    {
      id: 'you-signup',
      kind: 'signup',
      title: 'New VIP signup',
      detail: 'You, from the table card',
      at: visitor.joinedAt,
    },
    // A call writes the click too; when it was the first tap the row is the call.
    visitor.calledAt && visitor.calledAt.getTime() === visitor.clickedAt?.getTime()
      ? { id: 'you-call', kind: 'call', title: 'Called to order', detail, at: visitor.calledAt }
      : {
          id: 'you-click',
          kind: 'click',
          title: 'Offer link tapped',
          detail,
          at: visitor.clickedAt,
        },
    {
      id: 'you-redemption',
      kind: 'redemption',
      title: 'Gift shown in store',
      detail,
      at: visitor.redeemedAt,
    },
  ];
  return events
    .filter((e): e is typeof e & { at: Date } => e.at !== null)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map(({ at, ...item }) => ({
      ...item,
      age: formatAge(Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000))),
    }));
}

export interface LeadInput {
  name: string;
  email: string;
  /** Optional; anything typed must be a number we can call. */
  phone: string;
}

const FIELD_MAX = 160;

/** Every wrong field at once, in form order. */
export function leadProblems(input: LeadInput): [keyof LeadInput, string][] {
  const problems: [keyof LeadInput, string][] = [];
  if (!input.name) problems.push(['name', 'Enter your name.']);
  else if (input.name.length > FIELD_MAX) problems.push(['name', 'Shorten your name to fit.']);
  if (!EMAIL_RE.test(input.email) || input.email.length > FIELD_MAX) {
    problems.push(['email', 'Enter an email address we can reply to, like name@example.com.']);
  }
  if (input.phone && !toE164(input.phone)) {
    problems.push(['phone', 'Enter a phone number we can call, or leave it blank.']);
  }
  return problems;
}

/**
 * Keeps a checked lead (one per address) and tells `LEAD_NOTIFY_EMAIL` once. The alert is
 * keyed on `notified_at`, not on the row, so a lead whose first alert failed is retried when
 * they ask again. Asking again fills in a missing phone and changes nothing else: the form is
 * public, so anyone can type the address. 'limited' when a rate limit refused it; nothing is
 * stored then.
 */
export async function captureLead(input: LeadInput, ip: string): Promise<'saved' | 'limited'> {
  const email = input.email.toLowerCase();
  const allowed =
    (await consumeRateLimit(`lead:ip:${clientKey(ip)}`, 5, 3600)) &&
    (await consumeRateLimit('lead:day', 200, 86_400));
  if (!allowed) return 'limited';

  const phone = toE164(input.phone);
  const [lead] = await db()
    .insert(demoLead)
    .values({ name: input.name, email, phone })
    .onConflictDoUpdate({
      target: demoLead.email,
      set: { phone: sql`coalesce(${demoLead.phone}, excluded.phone)` },
    })
    .returning();
  if (lead.notifiedAt) return 'saved';

  const rows = [
    { label: 'Name', value: lead.name },
    { label: 'Email', value: lead.email, href: `mailto:${lead.email}` },
    ...(lead.phone ? [{ label: 'Phone', value: lead.phone, href: `tel:${lead.phone}` }] : []),
  ];
  const sent = await sendEmail(
    operationalEmail({
      to: notifyRecipients(),
      subject: `New demo lead: ${lead.name}`,
      heading: 'Someone who runs a restaurant tried the demo',
      paragraphs: [
        `${lead.name} went through the ${brand.name} demo and asked to hear about running it for their restaurant.`,
        detailRows(rows),
        'Reply to this email to answer them.',
      ],
      replyTo: lead.email,
    }),
  );
  if (sent.status === 'sent') {
    await db()
      .update(demoLead)
      .set({ notifiedAt: new Date() })
      .where(and(eq(demoLead.id, lead.id), isNull(demoLead.notifiedAt)));
  }
  return 'saved';
}

/** Deletes one lead, for a deletion request. False when it is already gone. */
export async function deleteLead(id: string): Promise<boolean> {
  const deleted = await db()
    .delete(demoLead)
    .where(eq(demoLead.id, id))
    .returning({ id: demoLead.id });
  return deleted.length > 0;
}
