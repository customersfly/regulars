import { and, eq } from 'drizzle-orm';
import { DEFAULT_GUEST_ACCENT, parseGuestAccent } from '#lib/guest-accent.js';
import { toE164 } from '#lib/phone.js';
import { hasOrderingWay } from '#lib/redemption.js';
import { restaurantProblems } from '#lib/validation.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, type Restaurant } from '#lib/server/db/schema.js';
import type { Problems } from '#lib/server/restaurants.js';
import { readLogo } from '#lib/server/upload-rules.js';
import { removeUpload, replaceUpload } from '#lib/server/uploads.js';

/**
 * What an owner edits on their Settings page: how guests order, where replies go, and the ink
 * and logo guests see. The provisioning facts (name, address, review link, the mode) are the
 * operator's, in `restaurants.ts`.
 */

export interface OwnerDetails {
  orderingUrl: string;
  orderingPhone: string;
  contactEmail: string;
}

/** The three as stored: the phone in E.164, an empty field as null. */
export type StoredDetails = { [K in keyof OwnerDetails]: string | null };

const NEEDS_LINK = 'Enter your ordering site’s link, or add a phone for orders first.';
const NEEDS_PHONE =
  'This number is the only way to order. Add your ordering site’s link before taking it off.';

/**
 * Saves the ordering link, the phone for orders and the reply-to address together, so saving
 * one never clears another. In a mode with an online door one of link and phone must stay: the
 * refusal sits on whichever the owner emptied. The write re-checks the mode, so an operator
 * switching it at the same moment cannot leave an online door with nothing behind it.
 */
export async function saveOwnerDetails(
  r: Pick<Restaurant, 'id' | 'redemption' | 'orderingPhone'>,
  input: OwnerDetails,
): Promise<{ saved: true; stored: StoredDetails } | Problems> {
  const problems: Problems['problems'] = restaurantProblems(input);
  if (problems.length) return { problems };

  const orderingUrl = input.orderingUrl.trim() || null;
  const orderingPhone = toE164(input.orderingPhone);
  const refusal = (): Problems => ({
    problems: [
      r.orderingPhone && !orderingPhone
        ? ['orderingPhone', NEEDS_PHONE]
        : ['orderingUrl', NEEDS_LINK],
    ],
  });
  if (!hasOrderingWay({ redemption: r.redemption, orderingUrl, orderingPhone })) return refusal();

  const written = await db()
    .update(restaurant)
    .set({
      orderingUrl,
      orderingPhone,
      contactEmail: input.contactEmail.trim().toLowerCase() || null,
    })
    .where(
      and(
        eq(restaurant.id, r.id),
        orderingUrl || orderingPhone ? undefined : eq(restaurant.redemption, 'in-store'),
      ),
    )
    .returning({
      orderingUrl: restaurant.orderingUrl,
      orderingPhone: restaurant.orderingPhone,
      contactEmail: restaurant.contactEmail,
    });
  return written[0] ? { saved: true, stored: written[0] } : refusal();
}

/** Stores one of the measured inks; the house amber is stored as none. False for anything else. */
export async function saveAccent(restaurantId: string, value: string): Promise<boolean> {
  const accent = parseGuestAccent(value);
  if (!accent) return false;
  await db()
    .update(restaurant)
    .set({ accent: accent === DEFAULT_GUEST_ACCENT ? null : accent })
    .where(eq(restaurant.id, restaurantId));
  return true;
}

const pointLogo = (restaurantId: string, logoKey: string | null) =>
  db().update(restaurant).set({ logoKey }).where(eq(restaurant.id, restaurantId));

/** Stores a new logo, then points the restaurant at it, then deletes the old one. */
export async function saveLogo(
  r: Pick<Restaurant, 'id' | 'logoKey'>,
  file: File | undefined,
): Promise<{ saved: true } | { problem: string }> {
  const checked = await readLogo(file);
  if ('none' in checked) return { problem: 'Choose an image first.' };
  if ('problem' in checked) return checked;
  const failed = await replaceUpload(
    checked.upload,
    () => pointLogo(r.id, checked.upload.key),
    r.logoKey,
  );
  return failed ? { problem: 'The logo could not be saved just now. Try again.' } : { saved: true };
}

/** Removes the logo. A logo already gone is the outcome asked for. */
export async function removeLogo(r: Pick<Restaurant, 'id' | 'logoKey'>): Promise<boolean> {
  return !r.logoKey || removeUpload(r.logoKey, () => pointLogo(r.id, null));
}
