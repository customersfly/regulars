<script lang="ts" module>
  /**
   * How a step learns whether it is the one being read. The handbook page owns
   * the scroll-spy and puts its current anchor here; a step compares its own
   * `id` against it. Context rather than a prop because the steps are written
   * inside the prose components, which never see the page's state.
   */
  export const HANDBOOK_ACTIVE = Symbol('handbook-active');

  export interface HandbookActive {
    readonly id: string;
  }
</script>

<script lang="ts">
  import { getContext, type Snippet } from 'svelte';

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

  const active = getContext<HandbookActive | undefined>(HANDBOOK_ACTIVE);

  // The handbook's one lit thing: the chip of the step currently under the
  // reader. Exactly one, because the scroll-spy names exactly one anchor.
  let lit = $derived(active?.id === id);
</script>

<li class="scroll-mt-24">
  <div class="flex items-center gap-4">
    <span
      class={[
        'flex size-12 shrink-0 items-center justify-center rounded-[0.875rem] font-display text-[22px] tabular-nums',
        lit ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground shadow-hard'
      ]}
      aria-hidden="true"
    >
      {n}
    </span>
    <h4 {id} data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      {title}
    </h4>
  </div>
  <div class="mt-3 ml-16 flex flex-col gap-3">{@render children()}</div>
</li>
