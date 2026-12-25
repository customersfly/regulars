<script lang="ts">
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

  /** Why a form was refused, announced when it appears. Nothing while there is no message. */
  let { message }: { message: string | null | undefined } = $props();
</script>

{#if message}
  <Alert.Root variant="destructive">
    <CircleAlertIcon />
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>
{/if}
