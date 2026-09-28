/**
 * The admin console's own sections: the rail under "Admin console"
 * (`admin/+layout.svelte`) and the phone menu's list (`header/menus.ts`) both
 * read this, so the two cannot drift. Browser-safe, no server imports.
 */
export interface ConsoleSection {
  href: string;
  label: string;
  /** Leaves the console: opens in a new tab and is never current. */
  external?: boolean;
  current: boolean;
}

const SECTIONS = [
  { href: '/admin', label: 'Restaurants' },
  { href: '/admin/leads', label: 'Demo leads' },
  // A link to the public deck, not a page under /admin: a second copy behind
  // the guard would be a second one to keep in step.
  { href: '/pitch', label: 'Pitch deck', external: true },
  { href: '/admin/handbook', label: 'Handbook' }
] as const;

/**
 * The sections with the current one marked. `/admin` is an allowlist, not a
 * prefix test: a prefix would match everything under it, so do not "simplify"
 * it back to startsWith.
 */
export function consoleSections(path: string): ConsoleSection[] {
  return SECTIONS.map((section) => ({
    ...section,
    current:
      !('external' in section) &&
      (section.href === '/admin'
        ? path === '/admin' || path.startsWith('/admin/restaurants')
        : path.startsWith(section.href))
  }));
}

/**
 * One restaurant's pages in the console: its band's rail and, on a phone, the
 * menu's list. `failedSends` rides the Failed sends tab as a count.
 */
export function restaurantSections(
  id: string,
  path: string,
  failedSends = 0
): (ConsoleSection & { count?: number })[] {
  const base = `/admin/restaurants/${id}`;
  return [
    { href: base, label: 'Overview' },
    { href: `${base}/customers`, label: 'Customers' },
    { href: `${base}/offers`, label: 'Offers' },
    { href: `${base}/sends`, label: 'Failed sends', count: failedSends },
    { href: `${base}/qr`, label: 'QR & print' }
  ].map((tab) => ({
    ...tab,
    // The overview is the bare path, so it is current only when nothing follows it.
    current: tab.href === base ? path === base : path.startsWith(tab.href)
  }));
}
