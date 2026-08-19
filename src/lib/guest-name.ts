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
 * Framework-free, though today every caller is server-side — the templates, and
 * the offer page's load, which serves only the greeting word because everything
 * a load returns is serialized into the page for whoever holds the bearer URL.
 * The staff redeem page deliberately shows the whole name instead — staff
 * matching a guest in front of them want all of it.
 */

/** The first word of a full name, or the whole thing when it is one word. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
