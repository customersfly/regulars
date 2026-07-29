<script lang="ts">
  import { page } from '$app/state';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // Hand-rolled underline nav, matching the admin layout's. Every href carries
  // the restaurant, so switching is just the same path under a different id.
  let base = $derived(`/dashboard/${data.restaurant.id}`);
  let links = $derived([
    { href: base, label: 'Results' },
    { href: `${base}/broadcasts`, label: 'Broadcasts' }
  ]);

  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === base ? path === base : path.startsWith(href);
  }

  /** Same page, different restaurant — not back to the top of the dashboard. */
  function switchTo(id: string): string {
    return page.url.pathname.replace(data.restaurant.id, id);
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pt-8">
  {#if data.restaurants.length}
    <nav class="flex flex-wrap items-center gap-2 pb-4" aria-label="Your restaurants">
      {#each data.restaurants as rest (rest.id)}
        <a
          href={switchTo(rest.id)}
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
