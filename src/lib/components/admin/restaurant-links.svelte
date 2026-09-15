<script lang="ts">
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';

  // The three screens a restaurant can be opened on, each labelled by whose
  // view it is ("Owner view", not "Dashboard"). The two that leave /admin open
  // in a new tab.
  let { id, slug, name }: { id: string; slug: string; name: string } = $props();

  const link =
    'inline-flex items-center gap-1 rounded-sm underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
</script>

<nav class="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-label="Open {name}">
  <a href="/admin/restaurants/{id}" aria-label="Manage: {name}" class="{link} font-medium">
    Manage
  </a>
  <a
    href="/dashboard/{slug}"
    target="_blank"
    rel="noopener"
    aria-label="Owner view: {name}"
    class="{link} text-muted-foreground hover:text-foreground"
  >
    Owner view
    <ExternalLinkIcon class="size-3" aria-hidden="true" />
  </a>
  <a
    href="/{slug}/vip"
    target="_blank"
    rel="noopener"
    aria-label="Guest signup: {name}"
    class="{link} text-muted-foreground hover:text-foreground"
  >
    Guest signup
    <ExternalLinkIcon class="size-3" aria-hidden="true" />
  </a>
</nav>
