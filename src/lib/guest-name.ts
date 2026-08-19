/**
 * The name a guest is addressed by.
 *
 * Signup asks for the guest's full name and `customer.name` stores it as typed,
 * but a greeting wants "Hi Elena," not "Hi Elena Rossi," — so every message and
 * page that speaks *to* the guest derives its greeting from here, and every
 * surface that speaks *about* them (the owner's customer list, the exports)
 * shows the full name. One function, so the welcome email, the birthday text and
 * the offer page cannot each pick a different word out of the same name.
 *
 * Framework-free and shared: the email and SMS templates call it on the server,
 * and the offer page calls it in the browser. The staff redeem page deliberately
 * does not — staff matching a guest in front of them want the whole name.
 */

/** The first word of a full name, or the whole thing when it is one word. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
