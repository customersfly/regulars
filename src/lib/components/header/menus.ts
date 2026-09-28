import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
import MonitorIcon from '@lucide/svelte/icons/monitor';
import MoonIcon from '@lucide/svelte/icons/moon';
import ShieldIcon from '@lucide/svelte/icons/shield';
import SunIcon from '@lucide/svelte/icons/sun';

/** What the header's two theme pickers offer: a menu on a wide screen, a toggle in the phone menu. */
export const THEMES = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon }
] as const;

export type Theme = (typeof THEMES)[number]['value'];

/** The signed-in areas an account's menu links to. */
export function accountLinks(role: string | null | undefined) {
  const admin = role === 'admin';
  const links = [];
  if (admin) links.push({ href: '/admin', label: 'Admin', icon: ShieldIcon });
  // Admins reach the owner dashboard of every restaurant.
  if (admin || role === 'owner') {
    links.push({
      href: '/dashboard',
      label: admin ? 'Restaurant dashboards' : 'Your results',
      icon: ChartNoAxesColumnIcon
    });
  }
  return links;
}

export interface MenuSection {
  href: string;
  label: string;
  current: boolean;
  /** Leaves the app: opens in a new tab. */
  external?: boolean;
}

/**
 * What the phone menu lists in the signed-in chrome: the current restaurant's
 * pages under `/dashboard/[slug]`, or the console's sections under `/admin`.
 * The same links and the same "current" rules as the page's own tab rail
 * (`dashboard/[slug]/+layout.svelte`, `admin/+layout.svelte`); change them together.
 */
export function appSections(
  routeId: string,
  path: string,
  data: { restaurant?: { name: string; slug: string } }
): { title: string; links: MenuSection[] } | null {
  if (routeId.startsWith('/dashboard/[slug]') && data.restaurant) {
    const base = `/dashboard/${data.restaurant.slug}`;
    return {
      title: data.restaurant.name,
      links: [
        { href: base, label: 'Results' },
        { href: `${base}/campaigns`, label: 'Campaigns' },
        { href: `${base}/settings`, label: 'Settings' }
      ].map((link) => ({
        ...link,
        current: link.href === base ? path === base : path.startsWith(link.href)
      }))
    };
  }
  if (routeId === '/admin' || routeId.startsWith('/admin/')) {
    return {
      title: 'Admin console',
      links: [
        {
          href: '/admin',
          label: 'Restaurants',
          current: path === '/admin' || path.startsWith('/admin/restaurants')
        },
        { href: '/admin/leads', label: 'Demo leads', current: path.startsWith('/admin/leads') },
        { href: '/pitch', label: 'Pitch deck', current: false, external: true },
        { href: '/admin/handbook', label: 'Handbook', current: path.startsWith('/admin/handbook') }
      ]
    };
  }
  return null;
}
