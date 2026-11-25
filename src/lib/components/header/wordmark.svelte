<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';

  /**
   * The site's wordmark: the favicon's charcoal with the lamp's plane and cream
   * type, the same in both modes (it is the brand, not page chrome). It is drawn
   * with the tokens, so the practice pages show it navy with a light blue plane.
   * The header and the phone menu share it, so the open menu's mark lands on the
   * closed one.
   */
  let { class: className }: { class?: string } = $props();
</script>

<span
  class={[
    'inline-flex items-center gap-2 rounded-full bg-primary-foreground py-1.5 pr-4 pl-3 font-display text-lg text-[oklch(0.96_0.01_85)]',
    className
  ]}
>
  <Logo class="size-6 text-primary" />
  CustomersFly
</span>
