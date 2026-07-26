/**
 * The login name for a restaurant's shared staff credential.
 *
 * It's a synthetic address on a subdomain that has no mailboxes and never will:
 * staff sign in with something they can read off a card and type on a phone,
 * and nobody needs to receive mail as "the staff of Fioritaly". It still has to
 * parse as an email, because Better Auth validates the field either way.
 */
export function staffEmailFor(slug: string): string {
  return `${slug}@staff.customersfly.com`;
}
