<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';

  /**
   * The site's wordmark: the plane beside the name, set straight on the bar with
   * no plate behind it. The header and the phone menu share it, so the open
   * menu's mark lands on the closed one.
   */
  let { class: className }: { class?: string } = $props();
</script>

<span class={['inline-flex items-center gap-2 px-1.5 py-1.5 font-display text-lg', className]}>
  <Logo class="size-6" />
  CustomersFly
</span>
