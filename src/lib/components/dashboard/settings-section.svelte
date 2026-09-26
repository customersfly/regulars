<script lang="ts">
  import type { Snippet } from 'svelte';

  // One section of the owner's Settings: its heading and intro on the left, its
  // card on the right, divided from the one above by a hairline. `id` is what
  // the admin console's setup checklist links to.
  let {
    id,
    title,
    intro,
    children
  }: { id: string; title: string; intro: Snippet; children: Snippet } = $props();
</script>

<section
  {id}
  class="grid scroll-mt-24 gap-6 border-t border-border py-8 lg:grid-cols-[18.75rem_minmax(0,1fr)] lg:gap-8"
>
  <div class="flex flex-col gap-2">
    <h2 class="font-display text-2xl sm:text-[1.75rem]">{title}</h2>
    <p class="max-w-[34ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
      {@render intro()}
    </p>
  </div>

  {@render children()}
</section>
