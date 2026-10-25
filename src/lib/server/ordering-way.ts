import { eq, isNotNull, or, type SQL } from 'drizzle-orm';
import { redeemsOnline, type Redemption } from '#lib/redemption.js';
import { restaurant } from './db/schema';

/** The part of a restaurant write that can take a way to order away. */
interface OrderingChange {
  redemption?: Redemption;
  orderingUrl?: string | null;
  orderingPhone?: string | null;
}

/**
 * `hasOrderingWay` as a WHERE clause over the row as it is when the write
 * lands. neon-http has no transactions, so a write that could leave an online
 * mode with no way to order carries its own check instead of trusting the row
 * it read: the owner may be clearing a field while the admin switches the mode.
 * A write that sets a field, or a mode without an online door, needs none. A
 * write that leaves the mode alone may keep it as it is, since a restaurant
 * already missing both is a setup gap the admin console shows, not a refusal.
 */
export function keepsOrderingWay(change: OrderingChange): SQL | undefined {
  const touchesOrdering =
    change.redemption !== undefined ||
    change.orderingUrl !== undefined ||
    change.orderingPhone !== undefined;
  if (!touchesOrdering) return undefined;
  if (change.redemption !== undefined && !redeemsOnline(change.redemption)) return undefined;
  if (change.orderingUrl || change.orderingPhone) return undefined;

  // The escape: the row has no online door, or this write does not give it one.
  const noDoor =
    change.redemption === undefined
      ? eq(restaurant.redemption, 'in-store')
      : eq(restaurant.redemption, change.redemption);
  const ways = [
    change.orderingUrl === undefined ? isNotNull(restaurant.orderingUrl) : undefined,
    change.orderingPhone === undefined ? isNotNull(restaurant.orderingPhone) : undefined
  ];
  return or(noDoor, ...ways);
}
