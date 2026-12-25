<script lang="ts">
  import * as Avatar from '#lib/components/ui/avatar/index.js';
  import { monogramLetter } from '#lib/monogram.js';

  /** A signed-in person: their picture if they have one, else their initial on charcoal. */
  let {
    user,
    class: className,
  }: { user: { name: string; image?: string | null }; class?: string } = $props();
</script>

<Avatar.Root class={className}>
  {#if user.image}
    <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
  {/if}
  <Avatar.Fallback class="bg-foreground font-display text-sm text-background">
    {monogramLetter(user.name)}
  </Avatar.Fallback>
</Avatar.Root>
