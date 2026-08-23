<script lang="ts">
  import { page } from '$app/state';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // Hand-rolled underline nav, matching the admin layout's. Every href carries
  // the restaurant, so switching is just the same path under a different slug.
  // An admin gets one more tab: the same restaurant's admin page, which is
  // where they came from and where the rest of the record lives.
  let base = $derived(`/dashboard/${data.restaurant.slug}`);
  let links = $derived([
    { href: base, label: 'Results' },
    { href: `${base}/campaigns`, label: 'Campaigns' },
    { href: `${base}/settings`, label: 'Settings' },
    ...(data.admin ? [{ href: `/admin/restaurants/${data.restaurant.id}`, label: 'Admin' }] : [])
  ]);

  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /**
   * The same *section* under a different restaurant — Results stays Results,
   * Campaigns stays Campaigns.
   *
   * Deliberately not a straight swap on the whole path. Anything deeper than
   * the section names a specific record: a broadcast belongs to one restaurant,
   * so carrying its id across produces a URL whose campaign the new restaurant
   * does not own, and `getBroadcast` is scoped, so the switch would land on
   * "that campaign no longer exists" — true, but a baffling thing to say to
   * someone who just clicked their own restaurant's name. Dropping to the
   * section is the honest equivalent.
   */
  function switchTo(slug: string): string {
    const rest = page.url.pathname.slice(base.length).split('/').filter(Boolean);
    const section = rest[0] ? `/${rest[0]}` : '';
    return `/dashboard/${slug}${section}`;
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pt-8">
  {#if data.restaurants.length}
    <nav class="flex flex-wrap items-center gap-2 pb-4" aria-label="Your restaurants">
      {#each data.restaurants as rest (rest.id)}
        <a
          href={switchTo(rest.slug)}
          class="rounded-full px-3 py-1 text-xs font-medium transition-colors {rest.id ===
          data.restaurant.id
            ? 'bg-primary-ink text-background'
            : 'bg-muted text-muted-foreground hover:text-foreground'}"
          aria-current={rest.id === data.restaurant.id ? 'true' : undefined}
        >
          {rest.name}
        </a>
      {/each}
    </nav>
  {/if}

  <nav class="flex gap-6 border-b" aria-label="Dashboard sections">
    {#each links as link (link.href)}
      <a
        href={link.href}
        class="-mb-px border-b-2 pb-3 text-sm font-medium transition-colors {isCurrent(link.href)
          ? 'border-primary-ink text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground'}"
        aria-current={isCurrent(link.href) ? 'page' : undefined}
      >
        {link.label}
      </a>
    {/each}
  </nav>
</div>

{@render children()}
