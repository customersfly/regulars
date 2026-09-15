<script lang="ts">
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';

  /**
   * The three screens a restaurant can be opened on, in one row.
   *
   * They were the thing an admin most often opened the wrong one of, because
   * the list only ever linked two of them and neither said whose screen it
   * was: the name went to the admin page and a grey `/slug/vip` underneath it
   * went to the guest page, while the owner's dashboard was reachable only by
   * opening the restaurant first. So each link here names **the person whose
   * view it is** rather than the feature behind it — "Owner view", not
   * "Dashboard" — since that is the distinction being got wrong.
   *
   * Plain text links, not three cells: the labels already say where each goes,
   * and a band of icon tiles and detail lines per restaurant made the list
   * three rows taller than the facts in it. Manage carries the weight because
   * it is the one that stays inside the console.
   *
   * The two that are not ours open in a new tab, and say so with the arrow
   * glyph: both leave /admin entirely, and an admin checking what a guest sees
   * is mid-task on this page rather than done with it. `/dashboard/{slug}`
   * needs no special case for the demo — an admin is an owner of every
   * restaurant there, and the slug only has to exist (decisions.md §38).
   */
  let { id, slug, name }: { id: string; slug: string; name: string } = $props();

  const link =
    'inline-flex items-center gap-1 rounded-sm underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
</script>

<nav class="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-label="Open {name}">
  <a href="/admin/restaurants/{id}" aria-label="Manage — {name}" class="{link} font-medium">
    Manage
  </a>
  <a
    href="/dashboard/{slug}"
    target="_blank"
    rel="noopener"
    aria-label="Owner view — {name}"
    class="{link} text-muted-foreground hover:text-foreground"
  >
    Owner view
    <ExternalLinkIcon class="size-3" aria-hidden="true" />
  </a>
  <a
    href="/{slug}/vip"
    target="_blank"
    rel="noopener"
    aria-label="Guest signup — {name}"
    class="{link} text-muted-foreground hover:text-foreground"
  >
    Guest signup
    <ExternalLinkIcon class="size-3" aria-hidden="true" />
  </a>
</nav>
