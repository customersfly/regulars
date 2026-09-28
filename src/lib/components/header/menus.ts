import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
import MonitorIcon from '@lucide/svelte/icons/monitor';
import MoonIcon from '@lucide/svelte/icons/moon';
import ShieldIcon from '@lucide/svelte/icons/shield';
import SunIcon from '@lucide/svelte/icons/sun';
import { consoleSections } from '$lib/components/admin/console-sections';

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
 * The same links and the same "current" rules as the page's own tab rail: the
 * console's come from `admin/console-sections.ts`, which its rail reads too; the
 * dashboard's repeat `dashboard/[slug]/+layout.svelte`, so change those together.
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
      links: consoleSections(path)
    };
  }
  return null;
}
