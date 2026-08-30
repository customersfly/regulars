<script lang="ts">
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
  import Settings2Icon from '@lucide/svelte/icons/settings-2';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';

  /**
   * The three screens a restaurant can be opened on, in one bar.
   *
   * They were the thing an admin most often opened the wrong one of, because
   * the list only ever linked two of them and neither said whose screen it
   * was: the name went to the admin page and a grey `/slug/vip` underneath it
   * went to the guest page, while the owner's dashboard was reachable only by
   * opening the restaurant first. So each cell here names **the person whose
   * view it is** rather than the feature behind it — "Owner view", not
   * "Dashboard" — since that is the distinction being got wrong.
   *
   * The two that are not ours open in a new tab, and say so with the arrow
   * glyph: both leave /admin entirely, and an admin checking what a guest sees
   * is mid-task on this page rather than done with it. `/dashboard/{slug}`
   * needs no special case for the demo — an admin is an owner of every
   * restaurant there, and the slug only has to exist (decisions.md §38).
   */
  let { id, slug, name }: { id: string; slug: string; name: string } = $props();

  let destinations = $derived([
    {
      href: `/admin/restaurants/${id}`,
      icon: Settings2Icon,
      label: 'Manage',
      detail: 'Settings, owners, QR',
      external: false
    },
    {
      href: `/dashboard/${slug}`,
      icon: LayoutDashboardIcon,
      label: 'Owner view',
      detail: 'Results the owner sees',
      external: true
    },
    {
      href: `/${slug}/vip`,
      icon: UserPlusIcon,
      label: 'Guest signup',
      detail: `Public page at /${slug}/vip`,
      external: true
    }
  ]);
</script>

<div class="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
  {#each destinations as dest (dest.href)}
    {@const Icon = dest.icon}
    <a
      href={dest.href}
      target={dest.external ? '_blank' : undefined}
      rel={dest.external ? 'noopener' : undefined}
      aria-label="{dest.label} — {name}"
      class="group/dest flex items-center gap-3 px-4 py-3 transition-colors hover:bg-primary/12 focus-visible:bg-primary/12 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span
        class="flex size-8 shrink-0 items-center justify-center rounded-md bg-card text-muted-foreground ring-1 ring-foreground/10 transition-colors group-hover/dest:text-primary-ink group-focus-visible/dest:text-primary-ink"
      >
        <Icon class="size-4" />
      </span>
      <span class="min-w-0">
        <span class="flex items-center gap-1 text-sm font-medium">
          {dest.label}
          {#if dest.external}
            <ExternalLinkIcon class="size-3 text-muted-foreground" aria-hidden="true" />
          {/if}
        </span>
        <span class="block truncate text-xs text-muted-foreground">{dest.detail}</span>
      </span>
    </a>
  {/each}
</div>
