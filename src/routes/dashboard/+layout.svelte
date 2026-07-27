<script lang="ts">
  import { page } from '$app/state';

  let { children } = $props();

  // Hand-rolled underline nav, matching the admin layout's. /dashboard is no
  // longer a single page, and a tab bar is the smallest thing that says so.
  const links = [
    { href: '/dashboard', label: 'Results' },
    { href: '/dashboard/broadcasts', label: 'Broadcasts' }
  ];

  function isCurrent(href: string): boolean {
    const path = page.url.pathname;
    return href === '/dashboard' ? path === '/dashboard' : path.startsWith(href);
  }
</script>

<div class="mx-auto w-full max-w-5xl px-4 pt-8">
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
