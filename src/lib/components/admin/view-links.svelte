<script lang="ts">
  import { signupPath } from '#lib/guest-links.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';

  /**
   * A restaurant as its owner and its guests see it. Both leave the console, so each opens a new
   * tab. `name` is said, not shown, where several restaurants share a page.
   */
  let { slug, name }: { slug: string; name?: string } = $props();
</script>

{#snippet view(href: string, label: string)}
  <Button {href} target="_blank" rel="noopener" variant="cta-outline" size="cta-sm">
    {label}<span class="sr-only">{name ? `: ${name}` : ''} (opens in a new tab)</span>
    <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
  </Button>
{/snippet}

{@render view(`/dashboard/${slug}`, 'Owner view')}
{@render view(signupPath(slug), 'Guest signup')}
