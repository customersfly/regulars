<script lang="ts">
  import type { Snippet } from 'svelte';

  // One step of the onboarding sequence. `id` is written by the caller, not
  // derived: it is a rail target and `sections.spec.ts` reads it as a literal.
  let {
    id,
    n,
    title,
    children
  }: {
    id: string;
    n: number;
    title: string;
    children: Snippet;
  } = $props();
</script>

<li class="scroll-mt-24">
  <div class="flex items-center gap-3">
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-md bg-card text-sm font-semibold tabular-nums ring-1 ring-foreground/10"
      aria-hidden="true"
    >
      {n}
    </span>
    <h4 {id} data-handbook-anchor class="scroll-mt-24 text-base font-semibold tracking-tight">
      {title}
    </h4>
  </div>
  <div class="mt-3 ml-11 flex flex-col gap-3">{@render children()}</div>
</li>
