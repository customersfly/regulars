/**
 * One restaurant's dashboard sections: the band's rail
 * (`dashboard/[slug]/+layout.svelte`) and the phone menu (`header/menus.ts`)
 * both read this, so the two cannot drift. An admin also gets the restaurant's
 * console page. Framework-free and shared with the browser.
 */
export interface DashboardSection {
  href: string;
  label: string;
  current: boolean;
}

export function dashboardSections(
  restaurant: { id: string; slug: string },
  path: string,
  admin = false
): DashboardSection[] {
  const base = `/dashboard/${restaurant.slug}`;
  return [
    { href: base, label: 'Results' },
    { href: `${base}/campaigns`, label: 'Campaigns' },
    { href: `${base}/settings`, label: 'Settings' },
    ...(admin ? [{ href: `/admin/restaurants/${restaurant.id}`, label: 'Admin' }] : [])
  ].map((section) => ({
    ...section,
    // Results is the base path, so it is current only there, not under every section.
    current: section.href === base ? path === base : path.startsWith(section.href)
  }));
}
