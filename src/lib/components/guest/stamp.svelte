<script lang="ts">
  // A rubber stamp in the restaurant's ink, pressed on a stock ticket: "Joined"
  // on the signup stub, "Enjoyed" on a spent gift. A spent ticket is stamped,
  // never greyed out. It presses in once as it appears (off under reduced
  // motion); that is the moment of success, and the only motion on the paper.
  let {
    label,
    detail = null,
    class: className
  }: {
    label: string;
    /** The smaller line under the label: a date, or what was joined. */
    detail?: string | null;
    class?: string;
  } = $props();
</script>

<p
  class={[
    'stamp inline-flex shrink-0 flex-col items-center rounded-lg border-2 border-primary-ink px-3 pt-1.5 pb-1 text-primary-ink',
    className
  ]}
>
  <span class="font-display text-lg leading-none tracking-[0.06em] uppercase">{label}</span>
  {#if detail}
    <span
      class="mt-1 border-t border-primary-ink pt-0.5 text-[10px] font-bold tracking-[0.14em] whitespace-nowrap uppercase tabular-nums"
    >
      {detail}
    </span>
  {/if}
</p>

<style>
  .stamp {
    rotate: -6deg;
    animation: press 150ms ease-out both;
  }

  @keyframes press {
    from {
      opacity: 0;
      scale: 1.25;
    }
    to {
      opacity: 1;
      scale: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .stamp {
      animation: none;
    }
  }
</style>
