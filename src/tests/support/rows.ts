import type { SessionUser } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import {
  customer,
  restaurant,
  restaurantMember,
  user,
  type Customer,
  type Restaurant,
} from '#lib/server/db/schema.js';
import {
  campaign,
  campaignRun,
  message,
  offer,
  offerItem,
  offerTemplate,
  type Campaign,
  type Message,
  type Offer,
} from '#lib/server/db/schema.js';

/**
 * Row builders with plausible defaults; pass only what the test is about. They write through
 * `db()`, so the test must destructure the `db` fixture.
 */

let counter = 0;
const next = () => (counter += 1);

export async function makeUser(
  values: { email?: string; name?: string; role?: 'admin' | null } = {},
): Promise<SessionUser> {
  const n = next();
  const [row] = await db()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      email: values.email ?? `person-${n}@example.com`,
      name: values.name ?? `Person ${n}`,
      emailVerified: true,
      role: values.role ?? null,
    })
    .returning();
  return { id: row.id, email: row.email, name: row.name, role: values.role ?? null };
}

export async function makeRestaurant(
  values: Partial<typeof restaurant.$inferInsert> = {},
): Promise<Restaurant> {
  const n = next();
  const [row] = await db()
    .insert(restaurant)
    .values({ name: `Test Kitchen ${n}`, slug: `test-kitchen-${n}`, ...values })
    .returning();
  return row;
}

/** Makes `owner` one of the restaurant's owners. */
export async function makeMember(owner: { id: string }, of: { id: string }): Promise<void> {
  await db().insert(restaurantMember).values({ userId: owner.id, restaurantId: of.id });
}

export async function makeCustomer(
  of: { id: string },
  values: Partial<typeof customer.$inferInsert> = {},
): Promise<Customer> {
  const n = next();
  const [row] = await db()
    .insert(customer)
    .values({
      restaurantId: of.id,
      name: `Guest ${n}`,
      email: `guest-${n}@example.com`,
      phone: `+1617555${String(n).padStart(4, '0')}`,
      emailConsentAt: new Date(),
      unsubscribeToken: crypto.randomUUID(),
      ...values,
    })
    .returning();
  return row;
}

/** A campaign of `type` (a welcome by default), active, or a broadcast that is sending. */
export async function makeCampaign(
  of: { id: string },
  values: Partial<typeof campaign.$inferInsert> = {},
): Promise<Campaign> {
  const type = values.type ?? 'welcome';
  const [row] = await db()
    .insert(campaign)
    .values({
      restaurantId: of.id,
      type,
      name: `${type} ${next()}`,
      status: type === 'broadcast' ? 'sending' : 'active',
      ...values,
    })
    .returning();
  return row;
}

/** A gift template, owned by `campaignId` when given. */
export async function makeTemplate(
  of: { id: string },
  values: Partial<typeof offerTemplate.$inferInsert> = {},
): Promise<typeof offerTemplate.$inferSelect> {
  const n = next();
  const [row] = await db()
    .insert(offerTemplate)
    .values({ restaurantId: of.id, name: `Gift ${n}`, description: `Gift ${n}`, ...values })
    .returning();
  return row;
}

/** A run of a broadcast or birthday campaign, running. */
export async function makeRun(
  of: { id: string },
  values: Partial<typeof campaignRun.$inferInsert> = {},
): Promise<typeof campaignRun.$inferSelect> {
  const [row] = await db()
    .insert(campaignRun)
    .values({ campaignId: of.id, ...values })
    .returning();
  return row;
}

/** An offer issued to `guest` by `from`. */
export async function makeOffer(
  guest: { id: string; restaurantId: string },
  from: { id: string },
  values: Partial<typeof offer.$inferInsert> = {},
): Promise<Offer> {
  const [row] = await db()
    .insert(offer)
    .values({
      token: crypto.randomUUID().replaceAll('-', ''),
      restaurantId: guest.restaurantId,
      customerId: guest.id,
      campaignId: from.id,
      ...values,
    })
    .returning();
  return row;
}

/** Snapshots gifts into `of`, a template each, in order. */
export async function makeOfferItems(
  of: Offer,
  gifts: { description: string; promoCode?: string | null; orderingUrl?: string | null }[],
): Promise<(typeof offerItem.$inferSelect)[]> {
  const items = [];
  for (const [position, gift] of gifts.entries()) {
    const template = await makeTemplate(
      { id: of.restaurantId },
      { campaignId: of.campaignId, position, ...gift },
    );
    const [row] = await db()
      .insert(offerItem)
      .values({ offerId: of.id, templateId: template.id, position, ...gift })
      .returning();
    items.push(row);
  }
  return items;
}

/** A ledger row about `guest`'s send, sent by email unless told otherwise. */
export async function makeMessage(
  guest: Customer,
  from: { id: string },
  values: Partial<typeof message.$inferInsert> = {},
): Promise<Message> {
  const [row] = await db()
    .insert(message)
    .values({
      restaurantId: guest.restaurantId,
      customerId: guest.id,
      campaignId: from.id,
      channel: 'email',
      kind: 'welcome',
      recipient: guest.email,
      status: 'sent',
      ...values,
    })
    .returning();
  return row;
}
