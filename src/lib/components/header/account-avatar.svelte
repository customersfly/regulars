<script lang="ts">
  import * as Avatar from '#lib/components/ui/avatar/index.js';
  import { monogramLetter } from '#lib/monogram.js';

  let {
    user,
    class: className,
    fallbackClass
  }: {
    user: { name: string; image?: string | null };
    class: string;
    fallbackClass: string;
  } = $props();
</script>

<Avatar.Root class={className}>
  {#if user.image}
    <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
  {/if}
  <Avatar.Fallback class={fallbackClass}>{monogramLetter(user.name)}</Avatar.Fallback>
</Avatar.Root>
