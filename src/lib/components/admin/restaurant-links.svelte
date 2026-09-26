<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { INK_BUTTON, OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';

  // The three screens a restaurant can be opened on, each labelled by whose
  // view it is ("Owner view", not "Dashboard"). Manage is the charcoal button,
  // the two that leave /admin are outlines and open in a new tab.
  let { id, slug, name }: { id: string; slug: string; name: string } = $props();
</script>

<nav class="flex flex-wrap items-center gap-2" aria-label="Open {name}">
  <Button
    href="/admin/restaurants/{id}"
    aria-label="Manage: {name}"
    variant="ghost"
    size="cta-sm"
    class={INK_BUTTON}
  >
    Manage
  </Button>
  <Button
    href="/dashboard/{slug}"
    target="_blank"
    rel="noopener"
    aria-label="Owner view: {name}"
    variant="outline"
    size="cta-sm"
    class={OUTLINE_BUTTON}
  >
    Owner view
    <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
  </Button>
  <Button
    href={signupPath(slug)}
    target="_blank"
    rel="noopener"
    aria-label="Guest signup: {name}"
    variant="outline"
    size="cta-sm"
    class={OUTLINE_BUTTON}
  >
    Guest signup
    <ExternalLinkIcon data-icon="inline-end" class="size-3 text-muted-foreground" />
  </Button>
</nav>
