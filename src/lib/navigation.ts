/**
 * Every list of links the chrome draws, in one place: the landing sections, the account
 * menu, the console and dashboard rails and the phone menu that repeats them. A page's
 * own rail and the phone menu read the same function, so the two cannot drift.
 * Shared with the browser; no server imports.
 */
import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
import MonitorIcon from '@lucide/svelte/icons/monitor';
import MoonIcon from '@lucide/svelte/icons/moon';
import ShieldIcon from '@lucide/svelte/icons/shield';
import SunIcon from '@lucide/svelte/icons/sun';

/** One link in a rail or menu. */
export interface NavLink {
  href: string;
  label: string;
  current: boolean;
  /** Leaves the app: opens in a new tab and is never current. */
  external?: boolean;
  /** Said beside the label; zero and null say nothing. */
  count?: number | null;
}

/** A route id without its layout groups: `/(site)/admin` is `/admin`. No route is ''. */
export function routePattern(routeId: string | null): string {
  return routeId ? routeId.replace(/\/\([^/]+\)/g, '') || '/' : '';
}

/**
 * The landing page's sections, in page order. Each id is the `id` on that section's
 * element: the header's scroll-spy, its nav and the footer all read this list.
 */
export const LANDING_SECTIONS: readonly { id: string; title: string }[] = [
  { id: 'how-it-works', title: 'How it works' },
  { id: 'results', title: 'The dashboard' },
  { id: 'included', title: 'What’s included' },
];

/** The theme choices: a menu on a wide screen, a segmented control in the phone menu. */
export const THEMES = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
] as const;

export type Theme = (typeof THEMES)[number]['value'];

/** Where a signed-in account's menu goes. Owners are members, so every account gets the dashboards. */
export function accountLinks(role: 'admin' | null | undefined) {
  const admin = role === 'admin';
  return [
    ...(admin ? [{ href: '/admin', label: 'Admin', icon: ShieldIcon }] : []),
    {
      href: '/dashboard',
      label: admin ? 'Restaurant dashboards' : 'Your results',
      icon: ChartNoAxesColumnIcon,
    },
  ];
}

/** The footer's link columns on the public pages. */
export const FOOTER_COLUMNS: readonly {
  title: string;
  links: { title: string; href: string }[];
}[] = [
  {
    title: 'Product',
    links: [
      ...LANDING_SECTIONS.map(({ id, title }) => ({ title, href: `/#${id}` })),
      { title: 'Try the demo', href: '/demo' },
    ],
  },
  {
    title: 'Account',
    links: [
      { title: 'Sign in', href: '/login' },
      { title: 'Contact', href: '/contact' },
      { title: 'Privacy', href: '/privacy' },
      { title: 'Terms', href: '/terms' },
    ],
  },
];

/** The one-row footer on the signed-in surfaces. */
export const APP_FOOTER_LINKS: readonly { title: string; href: string }[] = [
  { title: 'Privacy', href: '/privacy' },
  { title: 'Terms', href: '/terms' },
  { title: 'Contact', href: '/contact' },
];

const CONSOLE = [
  { href: '/admin', label: 'Restaurants' },
  { href: '/admin/leads', label: 'Demo leads' },
  { href: '/admin/jobs', label: 'Jobs' },
  // The public deck, not a page under /admin: a second copy would be a second to keep in step.
  { href: '/pitch', label: 'Pitch deck', external: true },
  { href: '/admin/handbook', label: 'Handbook' },
];

/** The admin console's sections. `/admin` is current for itself and every restaurant page. */
export function consoleSections(path: string): NavLink[] {
  return CONSOLE.map((section) => ({
    ...section,
    current:
      !section.external &&
      (section.href === '/admin'
        ? path === '/admin' || path.startsWith('/admin/restaurants')
        : path.startsWith(section.href)),
  }));
}

/** A path's own sections: the first is the bare base, current only there. */
function under(base: string, path: string, links: Omit<NavLink, 'current'>[]): NavLink[] {
  return links.map((link) => ({
    ...link,
    current: link.href === base ? path === base : path.startsWith(link.href),
  }));
}

/** One restaurant's pages in the console. `failedSends` rides its tab as a count. */
export function restaurantSections(id: string, path: string, failedSends = 0): NavLink[] {
  const base = `/admin/restaurants/${id}`;
  return under(base, path, [
    { href: base, label: 'Overview' },
    { href: `${base}/customers`, label: 'Customers' },
    { href: `${base}/offers`, label: 'Offers' },
    { href: `${base}/sends`, label: 'Failed sends', count: failedSends },
    { href: `${base}/qr`, label: 'QR & print' },
  ]);
}

/** One restaurant's owner dashboard. An admin also gets the restaurant's console page. */
export function dashboardSections(
  restaurant: { id: string; slug: string },
  path: string,
  admin = false,
): NavLink[] {
  const base = `/dashboard/${restaurant.slug}`;
  return under(base, path, [
    { href: base, label: 'Results' },
    { href: `${base}/campaigns`, label: 'Campaigns' },
    { href: `${base}/settings`, label: 'Settings' },
    ...(admin ? [{ href: `/admin/restaurants/${restaurant.id}`, label: 'Admin' }] : []),
  ]);
}

/**
 * What the phone menu lists on a signed-in page: the restaurant's pages under
 * `/dashboard/[slug]` or `/admin/restaurants/[id]`, else the console's sections. Reads
 * `restaurant` and `admin` from the page's data when a layout provides them.
 */
export function appSections(
  route: string,
  path: string,
  data: { restaurant?: { id: string; name: string; slug: string }; admin?: boolean },
): { title: string; links: NavLink[] } | null {
  const { restaurant } = data;
  if (route.startsWith('/dashboard/[slug]') && restaurant) {
    return { title: restaurant.name, links: dashboardSections(restaurant, path, data.admin) };
  }
  if (route.startsWith('/admin/restaurants/[id]') && restaurant) {
    return { title: restaurant.name, links: restaurantSections(restaurant.id, path) };
  }
  if (route === '/admin' || route.startsWith('/admin/')) {
    return { title: 'Admin console', links: consoleSections(path) };
  }
  return null;
}
