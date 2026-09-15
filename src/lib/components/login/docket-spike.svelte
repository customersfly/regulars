<script lang="ts">
  // Three dockets on a spike, purely decorative; nothing here may claim
  // revenue. Pinned to cream in both themes like `table-card.svelte`, so every
  // colour is a literal `oklch()`.
  const dockets = [
    {
      kind: 'Scan',
      time: '8:02 PM',
      line: 'Nadia joined the VIP club',
      // Not "Table 6": nothing in the product knows which table a card was on.
      foot: 'Table card scanned',
      rotate: '-5deg'
    },
    {
      kind: 'Send',
      time: '8:02 PM',
      line: 'Free tiramisu · code TIRAMISU',
      foot: 'Email + text · 1 segment',
      rotate: '3.5deg'
    },
    {
      kind: 'Click',
      time: '9:14 PM',
      line: 'Ordering link tapped',
      foot: 'First tap · counted once',
      rotate: '-2deg'
    }
  ];
</script>

<div class="relative w-full max-w-xs" aria-hidden="true">
  <div
    class="spike"
    style="background: linear-gradient(to bottom, oklch(0.8 0.152 78 / 0.9), oklch(0.8 0.152 78 / 0))"
  ></div>
  <div class="knob" style="background: oklch(0.8 0.152 78)"></div>

  <div class="flex flex-col items-center">
    {#each dockets as docket, i (docket.kind)}
      <div
        class={['ticket', i > 0 && '-mt-1.5']}
        style="transform: rotate({docket.rotate}); z-index: {i + 1}"
      >
        <div class="hole"></div>
        <div class="flex items-baseline justify-between gap-3 pt-1">
          <span
            class="text-[0.58rem] font-semibold tracking-[0.22em] uppercase"
            style="color: oklch(0.54 0.1206 66)"
          >
            {docket.kind}
          </span>
          <span class="text-[0.58rem] tabular-nums" style="color: oklch(0.5057 0.0263 47)">
            {docket.time}
          </span>
        </div>
        <p class="mt-1.5 font-display text-[0.9rem] leading-snug font-semibold text-balance">
          {docket.line}
        </p>
        <p class="mt-1 text-[0.6rem] leading-relaxed" style="color: oklch(0.5057 0.0263 47)">
          {docket.foot}
        </p>
      </div>
    {/each}
  </div>
</div>

<style>
  .spike {
    position: absolute;
    top: -1.5rem;
    bottom: 2rem;
    left: 50%;
    width: 2px;
    transform: translateX(-50%);
  }

  .knob {
    position: absolute;
    top: -1.75rem;
    left: 50%;
    height: 0.5rem;
    width: 0.5rem;
    border-radius: 9999px;
    transform: translateX(-50%);
  }

  .ticket {
    position: relative;
    width: 100%;
    padding: 0.75rem 1rem 1.35rem;
    color: oklch(0.2422 0.0181 44);
    background: oklch(0.985 0.012 85);
    border-radius: 0.5rem 0.5rem 0 0;
    /* Notches along the bottom edge. A mask clips box-shadow too, so these carry none. */
    --notch: 6px;
    mask-image: radial-gradient(var(--notch) at 50% 100%, #0000 98%, #000);
    mask-size: calc(2 * var(--notch)) 100%;
    mask-repeat: repeat-x;
  }

  .hole {
    position: absolute;
    top: 0.45rem;
    left: 50%;
    height: 0.34rem;
    width: 0.34rem;
    border-radius: 9999px;
    transform: translateX(-50%);
    background: oklch(0.155 0.014 48);
  }
</style>
