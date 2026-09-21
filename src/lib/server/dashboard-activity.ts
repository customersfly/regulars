import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './db';
import { customer, offer, offerItem, partner, reviewCountEntry } from './db/schema';
import { formatAge } from './time';
import { ACTIVITY_LIMIT, type ActivityItem } from '$lib/dashboard/activity';

/**
 * The last few things that happened to one restaurant, for the results page's
 * activity card. Four small reads, each ordered by an indexed timestamp and
 * cut to `ACTIVITY_LIMIT`, then merged and cut again: the newest six of the
 * newest six of each kind is the newest six overall.
 *
 * Every row is a real row. There is no generated arm here, so the demo
 * restaurant simply gets no card (`ownerActivity` is not called for it).
 */
export async function ownerActivity(rest: { id: string }): Promise<ActivityItem[]> {
  const referrer = alias(customer, 'referrer');
  const [signups, clicks, redemptions, readings] = await Promise.all([
    db
      .select({
        id: customer.id,
        name: customer.name,
        at: customer.createdAt,
        partnerName: partner.name,
        referrerName: referrer.name
      })
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
      .leftJoin(referrer, eq(referrer.id, customer.referredByCustomerId))
      .where(eq(customer.restaurantId, rest.id))
      .orderBy(desc(customer.createdAt))
      .limit(ACTIVITY_LIMIT),

    // `chosenItemId` is written by the same update that stamps the door, so a
    // clicked offer always has its item; the join is inner-safe either way.
    db
      .select({
        id: offer.id,
        at: offer.clickedAt,
        name: customer.name,
        gift: offerItem.description
      })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
      .where(and(eq(offer.restaurantId, rest.id), isNotNull(offer.clickedAt)))
      .orderBy(desc(offer.clickedAt))
      .limit(ACTIVITY_LIMIT),

    db
      .select({
        id: offer.id,
        at: offer.redeemedAt,
        name: customer.name,
        gift: offerItem.description
      })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
      .where(and(eq(offer.restaurantId, rest.id), isNotNull(offer.redeemedAt)))
      .orderBy(desc(offer.redeemedAt))
      .limit(ACTIVITY_LIMIT),

    // One more than the card shows: a reading is only news against the one
    // before it, so the oldest of these is read as a baseline and dropped.
    db
      .select({
        id: reviewCountEntry.id,
        at: reviewCountEntry.createdAt,
        count: reviewCountEntry.count
      })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, rest.id))
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(ACTIVITY_LIMIT + 1)
  ]);

  const now = Date.now();
  const age = (at: Date) => formatAge(Math.max(0, Math.round((now - at.getTime()) / 1000)));

  const items: { at: Date; item: ActivityItem }[] = [];

  for (const row of signups) {
    items.push({
      at: row.at,
      item: {
        id: `signup-${row.id}`,
        kind: 'signup',
        title: 'New VIP signup',
        // The friend whose link they opened, else the partner whose code they
        // scanned, else the table card: those are the only three ways in. The
        // owner already sees both names on their own list.
        detail: row.referrerName
          ? `${row.name}, referred by ${row.referrerName}`
          : `${row.name}, from ${row.partnerName ?? 'the table card'}`,
        age: age(row.at)
      }
    });
  }

  for (const row of clicks) {
    if (!row.at) continue;
    items.push({
      at: row.at,
      item: {
        id: `click-${row.id}`,
        kind: 'click',
        title: 'Offer link tapped',
        detail: row.gift ? `${row.gift} · ${row.name}` : row.name,
        age: age(row.at)
      }
    });
  }

  for (const row of redemptions) {
    if (!row.at) continue;
    items.push({
      at: row.at,
      item: {
        id: `redemption-${row.id}`,
        kind: 'redemption',
        title: 'Gift shown in store',
        detail: row.gift ? `${row.gift} · ${row.name}` : row.name,
        age: age(row.at)
      }
    });
  }

  // Only a reading that moved is activity: the counter is read on a schedule,
  // and a run that found the same number is not news.
  for (let i = 0; i < readings.length - 1; i++) {
    const current = readings[i];
    const before = readings[i + 1];
    if (current.count <= before.count) continue;
    const gained = current.count - before.count;
    items.push({
      at: current.at,
      item: {
        id: `review-${current.id}`,
        kind: 'review',
        title: gained === 1 ? 'New Google review' : `${gained} new Google reviews`,
        detail: `Count ${current.count}, up from ${before.count}`,
        age: age(current.at)
      }
    });
  }

  return items
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, ACTIVITY_LIMIT)
    .map((entry) => entry.item);
}
