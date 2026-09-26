import { consumeRateLimit, refundRateLimit } from '../rate-limit';

/**
 * Every cap that stands between a text and the Twilio bill. The admin retry
 * cap (`retry:{channel}:{restaurantId}`) is deliberately not here: it bounds
 * clicks, and a retried text still consumes the ceilings below.
 */

/** Abuse caps, not spend: consumed on the public signup path alone. */
const SIGNUP_PER_PHONE_PER_HOUR = 3;
const SIGNUP_PER_IP_PER_HOUR = 5;

/**
 * The spend ceilings, charged by every path that sends. Per restaurant first
 * so one broadcast cannot starve the others; the global is the blast radius.
 * The demo's public form keeps its far tighter cap.
 */
const RESTAURANT_PER_DAY = 500;
const DEMO_RESTAURANT_PER_DAY = 100;
const GLOBAL_PER_DAY = 1500;

const HOUR = 3600;
const DAY = 86_400;

/** Which cap turned a text down: they mean opposite things, and demand opposite records. */
export type SmsRefusal =
  /** The day's spend is gone: a real guest is owed a text. */
  | 'exhausted'
  /** The signup form's per-phone or per-IP cap: someone is hammering it. No record. */
  | 'abuse';

/**
 * The two spend ceilings, for any path about to send one text. Charged before
 * the claim so a refusal leaves nothing to unwind; returns false when either
 * is spent. The restaurant key is refunded when the global refuses, or the
 * restaurant would be locked out of a window it never spent.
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
 * all. A send that failed on its merits is not refunded: the call happened.
 */
export async function refundSendSmsBudget(restaurantId: string): Promise<void> {
  await refundRateLimit(`sms:rest:${restaurantId}`);
  await refundRateLimit('sms:global');
}

/**
 * The full signup chain: abuse caps first, then the spend ceilings, each
 * short-circuiting so one hammering number cannot burn a restaurant's day.
 */
export async function consumeSignupSmsBudget(
  to: string,
  clientAddress: string,
  restaurantId: string,
  opts: { demo?: boolean } = {}
): Promise<true | SmsRefusal> {
  if (!(await consumeRateLimit(`sms:phone:${to}`, SIGNUP_PER_PHONE_PER_HOUR, HOUR))) {
    return 'abuse';
  }
  if (!(await consumeRateLimit(`sms:ip:${clientAddress}`, SIGNUP_PER_IP_PER_HOUR, HOUR))) {
    return 'abuse';
  }
  return (await consumeSendSmsBudget(restaurantId, opts)) ? true : 'exhausted';
}
