import { consumeRateLimit, refundRateLimit } from '../rate-limit';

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
 * send, and it is charged per restaurant with no global partner. A retried
 * *text* still consumes the spend ceilings below on top of it — the click cap
 * bounds clicks, the ceilings bound the bill, and a billed path outside them
 * would be a hole in the blast radius the global cap exists to be.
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
 * The demo runs a far tighter per-restaurant cap. Its signup form is the one
 * public, unauthenticated surface that texts strangers on demand, and while it
 * was the only sender it lived behind a hard 100/day — a ceiling this module
 * must not quietly quintuple just because real restaurants got a bigger one.
 * (The email limits make the same demo-vs-real distinction, in the signup
 * action.)
 *
 * A broadcast to a list larger than the per-restaurant cap is not an error. The
 * fan-out engine charges these *before* it claims, so a refused recipient is
 * simply still owed their message: the run stays `sending` and drains against
 * tomorrow's window. The composer says as much when the list is big enough for
 * it to happen.
 */
const RESTAURANT_PER_DAY = 500;
const DEMO_RESTAURANT_PER_DAY = 100;
const GLOBAL_PER_DAY = 1500;

const HOUR = 3600;
const DAY = 86_400;

/** Which cap turned a signup text down — they mean opposite things. */
export type SignupSmsRefusal =
  /** The per-phone or per-IP cap: someone is hammering the form. No record. */
  | 'abuse'
  /** The day's spend is gone: a legitimate guest missed their one-shot text. */
  | 'budget';

/**
 * The two spend ceilings, for any path that is about to send one text.
 *
 * Charged before the claim (and, on the signup path, after the email has been
 * decided) so that a refusal costs nothing but the send itself: no claim to
 * unwind, no refund to get wrong, and the recipient stays due for the next
 * pass. Returns false when either ceiling is spent.
 *
 * The restaurant key is charged first and *refunded* when the global then
 * refuses: a counter inflated by another key's refusals would lock the
 * restaurant out of a window it never spent — up to a full day of hourly
 * passes each burning a phantom token, sending nothing.
 */
export async function consumeSendSmsBudget(
  restaurantId: string,
  opts: { demo?: boolean } = {}
): Promise<boolean> {
  const cap = opts.demo ? DEMO_RESTAURANT_PER_DAY : RESTAURANT_PER_DAY;
  if (!(await consumeRateLimit(`sms:rest:${restaurantId}`, cap, DAY))) return false;
  if (!(await consumeRateLimit('sms:global', GLOBAL_PER_DAY, DAY))) {
    await refundRateLimit(`sms:rest:${restaurantId}`);
    return false;
  }
  return true;
}

/**
 * Gives both spend tokens back after a consume that led to no Twilio call at
 * all — a claim that lost its race, a pre-send re-check that said no, a
 * provider throttle where nothing went out. See `refundRateLimit` for why a
 * send that failed on its merits is *not* refunded: the call happened.
 */
export async function refundSendSmsBudget(restaurantId: string): Promise<void> {
  await refundRateLimit(`sms:rest:${restaurantId}`);
  await refundRateLimit('sms:global');
}

/**
 * The full signup chain: abuse caps first, then the spend ceilings.
 *
 * Order matters. The abuse caps are the cheap, specific ones, and charging the
 * daily budget for a request the per-phone cap was going to refuse anyway would
 * let one number burn a restaurant's whole day. Each check short-circuits, so a
 * refusal further left never charges what is to its right.
 *
 * The refusal names its cap because the two demand opposite records: an abuse
 * refusal is a request that should never have happened and writes nothing,
 * while a budget refusal is a real guest losing the one welcome text they will
 * ever be owed — the caller ledgers that as a failed send so an admin can
 * retry it once the window resets.
 */
export async function consumeSignupSmsBudget(
  to: string,
  clientAddress: string,
  restaurantId: string,
  opts: { demo?: boolean } = {}
): Promise<{ ok: true } | { ok: false; reason: SignupSmsRefusal }> {
  if (!(await consumeRateLimit(`sms:phone:${to}`, SIGNUP_PER_PHONE_PER_HOUR, HOUR))) {
    return { ok: false, reason: 'abuse' };
  }
  if (!(await consumeRateLimit(`sms:ip:${clientAddress}`, SIGNUP_PER_IP_PER_HOUR, HOUR))) {
    return { ok: false, reason: 'abuse' };
  }
  return (await consumeSendSmsBudget(restaurantId, opts))
    ? { ok: true }
    : { ok: false, reason: 'budget' };
}
