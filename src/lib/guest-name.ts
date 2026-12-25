/**
 * The name a guest is greeted by. `customer.name` is the full name as typed; everything that
 * speaks to the guest takes the first word through here, everything about them shows it whole.
 */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
