<script lang="ts">
  import * as Avatar from '#lib/components/ui/avatar/index.js';
  import { monogramLetter } from '#lib/monogram.js';

  /** A signed-in person: their initial on charcoal. */
  let { user, class: className }: { user: { name: string }; class?: string } = $props();
</script>

<Avatar.Root class={className}>
  <Avatar.Fallback class="bg-foreground font-display text-sm text-background">
    {monogramLetter(user.name)}
  </Avatar.Fallback>
</Avatar.Root>
