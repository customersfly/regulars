<script lang="ts">
  import { page } from '$app/state';
  import { renderSVG } from 'uqr';

  /**
   * The deck's QR code, drawn on paper inside a mock. It is real and opens this deployment's
   * demo, so a prospect who scans the slide lands somewhere useful. Decorative to a screen
   * reader: the mocks around it are hidden pictures. Size it with a `size-*` class.
   */
  let { class: className }: { class?: string } = $props();

  // Safe to {@html}: the only input is the request's own origin.
  const svg = $derived(
    renderSVG(`${page.url.origin}/demo`, {
      border: 0,
      blackColor: '#1c1917',
      whiteColor: '#ffffff',
    }),
  );
</script>

<div class={['[&_svg]:size-full', className]} aria-hidden="true">
  {@html svg}
</div>
