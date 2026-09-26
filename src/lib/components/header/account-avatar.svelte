<script lang="ts">
  import * as Avatar from '$lib/components/ui/avatar';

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
  <Avatar.Fallback class={fallbackClass}>{user.name.charAt(0).toUpperCase()}</Avatar.Fallback>
</Avatar.Root>
