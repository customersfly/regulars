import { and, eq, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { customer, message, offer, referralReward } from '#lib/server/db/schema.js';

/**
 * Erases one of a restaurant's guests, for a deletion request: the guest, their offers and
 * gifts, every message sent to them, the referral rewards on either side (with the reward
 * offers they paid), and the link from any friend they brought. One transaction. Gift
 * lines and reward offers go by cascade; the rest is deleted by name, so an erasure never quietly
 * keeps a row. False when the guest is not that restaurant's.
 */
export async function forgetGuest(restaurantId: string, customerId: string): Promise<boolean> {
  return db().transaction(async (tx) => {
    const [guest] = await tx
      .select({ id: customer.id })
      .from(customer)
      .where(and(eq(customer.id, customerId), eq(customer.restaurantId, restaurantId)))
      .for('update');
    if (!guest) return false;
    await tx
      .delete(referralReward)
      .where(or(eq(referralReward.referrerId, guest.id), eq(referralReward.friendId, guest.id)));
    await tx.delete(message).where(eq(message.customerId, guest.id));
    await tx.delete(offer).where(eq(offer.customerId, guest.id));
    await tx
      .update(customer)
      .set({ referredByCustomerId: null })
      .where(eq(customer.referredByCustomerId, guest.id));
    await tx.delete(customer).where(eq(customer.id, guest.id));
    return true;
  });
}
