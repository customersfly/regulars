<script lang="ts">
  import { page } from '$app/state';
  import { Badge } from '$lib/components/ui/badge';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  const links = [
    { href: '/admin', label: 'Restaurants' },
    { href: '/admin/leads', label: 'Demo leads' }
  ];

  // /admin matches everything under it, so it only counts as current when the
  // path is exactly that or a restaurant page beneath it.
  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === '/admin'
      ? path === '/admin' || path.startsWith('/admin/restaurants')
      : path.startsWith(href);
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="font-display text-3xl font-semibold">CustomersFly admin</h1>
      <p class="text-sm text-muted-foreground">Signed in as {data.admin.email}</p>
    </div>
    <Badge variant="secondary" class="rounded-full">Administrator</Badge>
  </div>

  <nav class="mb-8 flex gap-1 border-b">
    {#each links as link (link.href)}
      <a
        href={link.href}
        aria-current={isCurrent(link.href) ? 'page' : undefined}
        class="-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors {isCurrent(
          link.href
        )
          ? 'border-foreground text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground'}"
      >
        {link.label}
      </a>
    {/each}
  </nav>

  {@render children()}
</div>
