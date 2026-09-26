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
