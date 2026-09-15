/**
 * The name a guest is greeted by. `customer.name` stores the full name as
 * typed; every surface that speaks to the guest takes the first word through
 * this one function, and every surface that speaks about them shows the whole.
 */

/** The first word of a full name, or the whole thing when it is one word. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
