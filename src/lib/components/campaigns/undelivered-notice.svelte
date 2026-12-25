<script lang="ts">
  import { countOf } from '#lib/format.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import InfoIcon from '@lucide/svelte/icons/info';

  /** What the owner is told about sends that failed: the operator handles them, not the owner. */
  let { failed, class: className }: { failed: number; class?: string } = $props();
</script>

<Alert.Root role="status" class={className}>
  <InfoIcon />
  <Alert.Title>{countOf(failed, 'message')} could not be delivered</Alert.Title>
  <Alert.Description>
    Usually the address or number no longer works. Your operator sees every one and sends again
    those that can still arrive, so there is nothing for you to do.
  </Alert.Description>
</Alert.Root>
