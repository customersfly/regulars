<script lang="ts">
  import { cn } from '$lib/utils';
  import { monogramLetter } from '$lib/monogram';

  // The restaurant's mark: the uploaded logo, or the same initial badge the
  // restaurant's emails open with — `monogramLetter` is the one answer to
  // "which letter", so the owner is promised one fallback and gets one
  // (decisions.md §37).
  //
  // It lives under `guest/` because the guest pages are who it is *for*, but
  // the owner dashboard's header band and the settings page's brand preview
  // render it too. That is the point of them: an owner deciding whether their
  // logo works is looking at the component their guests look at, not at a
  // second drawing of the same idea.
  let {
    name,
    logoKey,
    class: className
  }: { name: string; logoKey: string | null; class?: string } = $props();
</script>

{#if logoKey}
  <img
    src="/logos/{logoKey}"
    alt="{name} logo"
    class={cn(
      'size-20 rounded-full bg-card object-cover ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
  />
{:else}
  <div
    class={cn(
      'flex size-20 items-center justify-center rounded-full bg-primary/15 font-display text-3xl font-bold text-primary-ink ring-1 ring-foreground/15 ring-offset-4 ring-offset-background',
      className
    )}
    aria-hidden="true"
  >
    {monogramLetter(name)}
  </div>
{/if}
