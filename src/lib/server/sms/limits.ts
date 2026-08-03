import { consumeRateLimit } from '../rate-limit';

/**
 * Every cap that stands between a text and the Twilio bill, in one module.
 *
 * SMS is the only thing this product does that costs real money per recipient,
 * and it now sends for every restaurant rather than the demo alone. These caps
 * were four numbers inlined in the signup action while the demo was the only
 * sender; three call sites (signup, the fan-out engine, the sequence) is one
 * too many for that, and a spend ceiling that is 100 in one file and 500 in
 * another is not a ceiling.
 *
 * Deliberately *not* here: `retry:{channel}:{restaurantId}`, which lives with
 * the admin retry path. It caps a human clicking a button, not an automated
 * send, and it is charged per restaurant with no global partner.
 */

/**
 * The signup form is public and unauthenticated, so these two cap the *abuse*
 * rather than the spend: one phone and one browser can only be made to ring so
 * often. Consumed on the signup path alone — a scheduled send has no visitor IP
 * and its recipients were already claimed once each.
 */
const SIGNUP_PER_PHONE_PER_HOUR = 3;
const SIGNUP_PER_IP_PER_HOUR = 5;

/**
 * The spend ceilings, charged by every path that sends.
 *
 * Per restaurant first, so one busy restaurant's broadcast cannot starve the
 * others — a shared global cap alone would let whoever drains first take the
 * day's budget. The global is the blast radius: one compromised signup form, or
 * one broadcast composed against a list nobody checked, and this is the number
 * that decides how large the invoice can get before a human sees it.
 *
 * A broadcast to a list larger than the per-restaurant cap is not an error. The
 * fan-out engine charges these *before* it claims, so a refused recipient is
 * simply still owed their message: the run stays `sending` and drains against
 * tomorrow's window. The composer says as much when the list is big enough for
 * it to happen.
 */
const RESTAURANT_PER_DAY = 500;
const GLOBAL_PER_DAY = 1500;

const HOUR = 3600;
const DAY = 86_400;

/**
 * The two spend ceilings, for any path that is about to send one text.
 *
 * Charged before the claim (and, on the signup path, after the email has been
 * decided) so that a refusal costs nothing but the send itself: no claim to
 * unwind, no refund to get wrong, and the recipient stays due for the next
 * pass. Returns false when either ceiling is spent.
 */
export async function consumeSendSmsBudget(restaurantId: string): Promise<boolean> {
  return (
    (await consumeRateLimit(`sms:rest:${restaurantId}`, RESTAURANT_PER_DAY, DAY)) &&
    (await consumeRateLimit('sms:global', GLOBAL_PER_DAY, DAY))
  );
}

/**
 * The full signup chain: abuse caps first, then the spend ceilings.
 *
 * Order matters. The abuse caps are the cheap, specific ones, and charging the
 * daily budget for a request the per-phone cap was going to refuse anyway would
 * let one number burn a restaurant's whole day. `&&` short-circuits, so a
 * refusal further left never charges what is to its right.
 */
export async function consumeSignupSmsBudget(
  to: string,
  clientAddress: string,
  restaurantId: string
): Promise<boolean> {
  return (
    (await consumeRateLimit(`sms:phone:${to}`, SIGNUP_PER_PHONE_PER_HOUR, HOUR)) &&
    (await consumeRateLimit(`sms:ip:${clientAddress}`, SIGNUP_PER_IP_PER_HOUR, HOUR)) &&
    (await consumeSendSmsBudget(restaurantId))
  );
}
