<script lang="ts" module>
  import { createContext } from 'svelte';

  /**
   * How a step learns whether it is the one being read. The handbook page owns
   * the scroll-spy and puts its current anchor here; a step compares its own
   * `id` against it. Context rather than a prop because the steps are written
   * inside the prose components, which never see the page's state.
   */
  export const [getHandbookActive, setHandbookActive] = createContext<{ readonly id: string }>();
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { TOPIC_HEADING } from './topic.svelte';
  import { HANDBOOK_TOPICS, type HandbookTopicId } from './topics';

  // One step of the onboarding sequence, a topic with a numbered chip. `id` is
  // written by the caller, as a `Topic`'s is, for `sections.spec.ts` to read.
  let {
    id,
    n,
    children
  }: {
    id: HandbookTopicId;
    n: number;
    children: Snippet;
  } = $props();

  const active = getHandbookActive();

  // The handbook's one lit thing: the chip of the step currently under the
  // reader. Exactly one, because the scroll-spy names exactly one anchor.
  let lit = $derived(active.id === id);
</script>

<li>
  <div class="flex items-center gap-4">
    <span
      class={[
        'flex size-12 shrink-0 items-center justify-center rounded-xl font-display text-[22px] tabular-nums',
        lit ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground shadow-hard'
      ]}
      aria-hidden="true"
    >
      {n}
    </span>
    <h3 {id} data-handbook-anchor class={TOPIC_HEADING}>{HANDBOOK_TOPICS[id]}</h3>
  </div>
  <div class="mt-3 ml-16 flex flex-col gap-3">{@render children()}</div>
</li>
