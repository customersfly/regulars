<script lang="ts">
  /**
   * The regulars mark: the lamp as one flat disc. On a light ground it is lit from
   * inside an ink ring, since amber alone is 1.3:1 on the ground and would barely
   * register; in the dark the disc is the lamp and needs no ring. `mono` hands the
   * colour to the parent through `currentColor`: the lamp on a charcoal block, grey on
   * a guest page. Size it with a `size-*` class. Decorative unless given a `title`.
   */
  let {
    mono = false,
    title,
    class: className,
  }: { mono?: boolean; title?: string; class?: string } = $props();
</script>

<svg
  viewBox="0 0 32 32"
  class={['shrink-0', !mono && 'text-foreground', className]}
  role={title ? 'img' : undefined}
  aria-hidden={title ? undefined : 'true'}
  xmlns="http://www.w3.org/2000/svg"
>
  {#if title}<title>{title}</title>{/if}
  {#if mono}
    <circle cx="16" cy="16" r="16" fill="currentColor" />
  {:else}
    <circle
      cx="16"
      cy="16"
      r="14.75"
      stroke-width="2.5"
      class="fill-primary stroke-current dark:stroke-primary"
    />
  {/if}
</svg>
